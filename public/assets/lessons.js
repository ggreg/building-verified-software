(() => {
  const players = new Map();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  function setup(element, lesson) {
    let mode='broken', index=0, timer=null;
    const play=element.querySelector('[data-action="play"]');
    const controls=element.querySelector('.trace-controls');
    const modes=element.querySelector('.trace-modes');
    const stop=()=>{ if(timer) clearInterval(timer); timer=null; play.textContent='Play'; element.classList.remove('playing'); };
    function render() {
      const frames=lesson[mode], frame=frames[index];
      element.dataset.status=frame.status;
      element.querySelectorAll('.trace-node').forEach((node,i)=>{
        node.querySelector('strong').textContent=frame.state[i];
        node.classList.toggle('is-active',frame.edge.includes(i));
      });
      const coords=[100,300,500], a=coords[frame.edge[0]], b=coords[frame.edge[1]];
      element.querySelector('.flow-line').setAttribute('d',`M${a} 10 Q${(a+b)/2} 45 ${b} 10`);
      element.querySelector('.trace-flow circle').setAttribute('cx',b);
      element.querySelector('.frame-position').textContent=`${mode==='broken'?'Failure':'Repair'} · Step ${index+1} of ${frames.length}`;
      element.querySelector('.frame-caption h5').textContent=frame.title;
      element.querySelector('.frame-caption p').textContent=frame.note;
      element.querySelector('.trace-verdict').textContent=frame.status==='danger'?'Obligation not met':frame.status==='safe'?'Repair holds in this illustrated trace':'Inspect this step';
      element.querySelector('[data-action="previous"]').disabled=index===0;
      element.querySelector('[data-action="next"]').disabled=index===frames.length-1;
      modes.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===mode)));
    }
    modes.addEventListener('click',event=>{
      const button=event.target.closest('[data-mode]'); if(!button)return;
      stop(); mode=button.dataset.mode; index=0;render();
    });
    controls.addEventListener('click',event=>{
      const button=event.target.closest('[data-action]');if(!button)return;
      const action=button.dataset.action;
      if(action==='play'){
        if(timer){stop();return;}
        if(index===lesson[mode].length-1)index=0;
        play.textContent='Pause';element.classList.toggle('playing',!reduced.matches);render();
        timer=setInterval(()=>{index++;render();if(index===lesson[mode].length-1)stop();},2200);
      }else{
        stop();index=action==='reset'?0:Math.max(0,Math.min(lesson[mode].length-1,index+(action==='next'?1:-1)));render();
      }
    });
    controls.hidden=modes.hidden=false;render();players.set(element,{stop});
  }
  fetch('assets/lessons.json').then(r=>{if(!r.ok)throw Error('Unable to load traces');return r.json();}).then(data=>{
    for(const element of document.querySelectorAll('.trace-player')){
      const lesson=data.find(l=>l.id===element.dataset.lesson);if(lesson)setup(element,lesson);
    }
  }).catch(()=>{ /* Every illustrated step remains available in the static transcript. */ });
  document.addEventListener('problemchange',()=>{for(const player of players.values())player.stop();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)for(const player of players.values())player.stop();});
  addEventListener('pagehide',()=>{for(const player of players.values())player.stop();});
  for(const button of document.querySelectorAll('.copy-solution')){
    button.hidden=false;
    button.addEventListener('click',async()=>{
      const box=button.closest('.solution-code'),status=box.querySelector('.copy-status');
      try {await navigator.clipboard.writeText(box.querySelector('code').textContent);status.textContent='Code copied.';}
      catch {status.textContent='Copy is unavailable here. Select the code to copy it manually.';}
    });
  }
})();
