"""Loopback-only teaching API. No authentication; do not expose to a network."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import argparse
from socketserver import TCPServer
import json
from ledger import Ledger, LedgerError


class Handler(BaseHTTPRequestHandler):
    ledger = None

    def respond(self, status, value):
        body = json.dumps(value, allow_nan=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers(); self.wfile.write(body)

    def do_GET(self):
        if self.path == "/state":
            self.respond(200, self.ledger.snapshot())
        else:
            self.respond(404, {"error": "Use GET /state or a documented POST operation"})

    def do_POST(self):
        methods = {"/submit": ("submit", ("tenant", "key", "width")),
                   "/claim": ("claim", ("tenant", "key")),
                   "/cancel": ("cancel", ("tenant", "key")),
                   "/release": ("release", ("tenant", "key", "tickets")),
                   "/publish": ("publish", ("tenant", "key", "tickets", "payload"))}
        if self.path not in methods:
            return self.respond(404, {"error": "Unknown operation"})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 65536:
                return self.respond(400, {"error": "Expected a JSON body of at most 64 KiB"})
            data = json.loads(self.rfile.read(size), parse_constant=lambda x: (_ for _ in ()).throw(ValueError(x)))
            name, fields = methods[self.path]
            result = getattr(self.ledger, name)(*(data[field] for field in fields))
            self.respond(200, {"result": result})
        except (ValueError, KeyError, TypeError) as error:
            self.respond(400, {"error": str(error)})
        except LedgerError as error:
            self.respond(409, {"error": type(error).__name__, "message": str(error)})


class LocalServer(ThreadingHTTPServer):
    def server_bind(self):
        # This loopback-only demo has a known host name; no reverse DNS needed.
        TCPServer.server_bind(self)
        self.server_name = "localhost"
        self.server_port = self.server_address[1]


def create_server(path, port=8765):
    handler = type("LedgerHandler", (Handler,), {"ledger": Ledger(path)})
    return LocalServer(("127.0.0.1", port), handler)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", default="claim-ledger.sqlite")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    server = create_server(args.db, args.port)
    print(f"Teaching API: http://127.0.0.1:{server.server_address[1]}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
