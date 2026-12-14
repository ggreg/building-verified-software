(() => {
  const key='bvs.capstone.v1';
  const boxes=[...document.querySelectorAll('[data-milestone]')];
  let saved=[];
  try {const value=JSON.parse(localStorage.getItem(key));if(Array.isArray(value))saved=value;}catch{}
  for(const box of boxes)box.checked=saved.includes(box.dataset.milestone);
  function render(persist=false){
    const done=boxes.filter(b=>b.checked).map(b=>b.dataset.milestone);
    document.getElementById('project-progress').textContent=`${done.length} of ${boxes.length} milestones complete`;
    for(const box of boxes)box.closest('.milestone').classList.toggle('done',box.checked);
    if(persist)try{localStorage.setItem(key,JSON.stringify(done));}catch{}
  }
  for(const box of boxes)box.addEventListener('change',()=>render(true));
  const reset=document.getElementById('reset-project');reset.hidden=false;
  reset.addEventListener('click',()=>{for(const box of boxes)box.checked=false;render(true);});
  render();
})();
