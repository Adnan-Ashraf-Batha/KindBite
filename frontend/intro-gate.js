/* Intro gate. The intro plays once per browser session, and never for reduced motion or for a signed-in visitor who is reloading, nor when the page is opened by tapping a phone alert.
   While it plays, the cover shows (kb-intro) and the page's own entrance animations wait (kb-hold).
   Failsafe: if the intro script never takes over (it sets __kbOK the moment it runs), everything is released after 5 seconds. */
(function(){var d=document.documentElement;try{if(matchMedia('(prefers-reduced-motion:reduce)').matches)return}catch(e){}
try{if(sessionStorage.getItem('kbIntroSeen'))return}catch(e){}
try{var s=JSON.parse(localStorage.getItem('kb.hint')||'null');if(s&&Date.now()-(s.last||0)<=6e5)return}catch(e){}
try{if(/[?&]push=1(&|$)/.test(location.search))return}catch(e){}
d.classList.add('kb-intro','kb-hold');
try{sessionStorage.setItem('kbIntroSeen','1')}catch(e){}
var rel=function(){d.classList.remove('kb-intro','kb-hold')},arm=function(){window.__kbFs=setTimeout(function(){if(!window.__kbOK)rel()},5000)};
if(document.visibilityState==='hidden')document.addEventListener('visibilitychange',function f(){document.removeEventListener('visibilitychange',f);arm()});else arm()}());
