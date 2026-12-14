"""Package only the reviewed capstone source files, with stable ZIP metadata."""
from pathlib import Path
import sys
import zipfile

root = Path(__file__).resolve().parents[1]
files = ['README.md', 'ledger.py', 'starter.py', 'test_ledger.py', 'model.py', 'demo.py', 'server.py']
output = Path(sys.argv[1])
output.parent.mkdir(parents=True, exist_ok=True)
with zipfile.ZipFile(output, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
    for name in files:
        info = zipfile.ZipInfo('claim-ledger/' + name, (2026, 12, 14, 0, 0, 0))
        info.compress_type = zipfile.ZIP_DEFLATED
        info.external_attr = 0o644 << 16
        archive.writestr(info, (root / 'projects/claim-ledger' / name).read_bytes())
print('Packaged 7 capstone source files')
