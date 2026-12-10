if(location.hash){
  history.replaceState(null,'',location.pathname+location.search);
  document.getElementById('offline-link-help').hidden=false;
}
