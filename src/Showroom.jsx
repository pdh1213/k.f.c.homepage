import React,{useEffect,useRef,useState} from 'react';
import {api} from './api.js';
import LiquidNavbar,{NimbusIcons} from '../components/ui/liquid-glass-navbar.tsx';
import GlassFolder from '../components/ui/glass-folder-cards.tsx';
import ProjectFlipGallery from '../components/ui/project-flip-gallery.jsx';
import GlassIconReveal from '../components/ui/liquid-glass-logo-reveal.tsx';
import ShowroomChatbot from './ShowroomChatbot.jsx';
import LoadingIndicator from '../components/ui/loading-indicator.jsx';
import SunMoonThemeToggle from '../components/ui/sun-moon-theme-toggle.tsx';
import {isDesktop} from './desktop.js';
import './showroom.css';

let introSeen=false;
const sectionIds=['showroom-intro','showroom-projects','showroom-competitions'];
const categories=[
  {kind:'webapp',title:'웹앱 폴더',description:'동아리원이 만든 웹앱을 모아 볼 수 있어요.'},
  {kind:'robot',title:'로봇 프로젝트 폴더',description:'설계하고 제작한 로봇 프로젝트를 살펴보세요.'}
];

function ProjectFolder({folder,projects,onOpen}){
  const frame=useRef(null);
  const [width,setWidth]=useState(310);
  useEffect(()=>{
    if(!frame.current)return;
    const observer=new ResizeObserver(([entry])=>{
      setWidth(Math.min(310,entry.contentRect.width));
    });
    observer.observe(frame.current);
    return ()=>observer.disconnect();
  },[]);
  const photo=projects.find(project=>project.imageUrl)?.imageUrl;
  return <article className="showroom-project showroom-category">
    <div ref={frame} className="showroom-folder-frame">
      <GlassFolder label={folder.title} meta={`작품 ${projects.length}개`} image={photo} frontImage={photo}
        files={projects.map(project=>({name:project.name,meta:project.author,image:project.imageUrl}))}
        open={false} action="none" width={width} onOpenChange={open=>{if(open)onOpen(folder.kind)}}/>
    </div>
    <div className="showroom-project-copy"><p>{folder.description}</p></div>
  </article>;
}

export function ShowroomFolders({projects,onOpen}){
  const folders=categories.map(folder=>({...folder,projects:projects.filter(project=>project.kind===folder.kind)}))
    .sort((a,b)=>Number(!a.projects.length)-Number(!b.projects.length));
  return <div className="showroom-project-grid">{folders.map(folder=>folder.projects.length
    ? <ProjectFolder key={folder.kind} folder={folder} projects={folder.projects} onOpen={onOpen}/>
    : <article className="showroom-project showroom-folder-empty" key={folder.kind}>
        {NimbusIcons.folder}<div><h3>{folder.title}</h3><p>첫 작품을 준비 중이에요.</p></div>
      </article>)}</div>;
}

export function showroomItems(user,desktop=false){
  const items=[
    {label:'Showroom',icon:NimbusIcons.home,fx:'glow'},
    {label:'Projects',icon:NimbusIcons.folder,fx:'pop'},
    {label:'Competitions',icon:NimbusIcons.trophy,fx:'glow'},
    {label:user?'Member Space':'Log in',icon:NimbusIcons.user,fx:'wave'}
  ];
  if(!desktop)items.push({label:'Windows App',icon:NimbusIcons.download,fx:'drop'});
  return items;
}
export default function Showroom({go,user}){
  const [data,setData]=useState({projects:[],competitions:[]});
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [attempt,setAttempt]=useState(0);
  const [activeFolder,setActiveFolder]=useState(null);
  const [focusProjectId,setFocusProjectId]=useState(null);
  const [active,setActive]=useState(0);
  const [intro,setIntro]=useState(()=>!introSeen);
  const [reducedMotion]=useState(()=>typeof window!=='undefined'&&window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const introTimer=useRef(null);
  const navigationTimer=useRef(null);
  const scrollRoot=useRef(null);
  const header=useRef(null);
  const jumpTarget=useRef(null);
  useEffect(()=>{
    const root=scrollRoot.current;
    const sections=sectionIds.map(id=>root.querySelector('#'+id));
    let frame=0;
    function sync(){
      frame=0;
      if(navigationTimer.current!==null)return;
      const max=Math.max(0,root.scrollHeight-root.clientHeight);
      if(jumpTarget.current!==null && Math.abs(root.scrollTop-Math.min(max,jumpTarget.current))>2)return;
      jumpTarget.current=null;
      const boundary=header.current.getBoundingClientRect().bottom+Math.min(100,root.clientHeight*0.16);
      const current=max>0 && root.scrollTop>=max-2 ? 2 : sections.reduce((last,section,index)=>
        section.getBoundingClientRect().top<=boundary ? index : last,0);
      setActive(current);
    }
    function schedule(){if(!frame)frame=requestAnimationFrame(sync)}
    function resume(){jumpTarget.current=null;schedule()}
    function onKey(event){
      if(['PageUp','PageDown','Home','End','ArrowUp','ArrowDown',' '].includes(event.key))resume();
    }
    root.addEventListener('scroll',schedule,{passive:true});
    root.addEventListener('scrollend',resume);
    root.addEventListener('wheel',resume,{passive:true});
    root.addEventListener('touchstart',resume,{passive:true});
    root.addEventListener('keydown',onKey);
    const observer=new ResizeObserver(schedule);
    for(const element of [root,header.current,...sections])observer.observe(element);
    schedule();
    return ()=>{
      cancelAnimationFrame(frame);
      observer.disconnect();
      root.removeEventListener('scroll',schedule);
      root.removeEventListener('scrollend',resume);
      root.removeEventListener('wheel',resume);
      root.removeEventListener('touchstart',resume);
      root.removeEventListener('keydown',onKey);
    };
  },[]);
  useEffect(()=>{if(!intro)return;introSeen=true;introTimer.current=window.setTimeout(()=>setIntro(false),reducedMotion?700:6500);return()=>window.clearTimeout(introTimer.current)},[intro,reducedMotion]);
  useEffect(()=>()=>window.clearTimeout(navigationTimer.current),[]);
  useEffect(()=>{
    let alive=true;
    setError('');
    setLoading(true);
    api('/api/showroom').then(r=>{if(alive)setData({projects:r.projects||[],competitions:r.competitions||[]})})
      .catch(e=>{if(alive)setError(e.message||'쇼룸을 불러오지 못했습니다.')})
      .finally(()=>{if(alive)setLoading(false)});
    return()=>{alive=false};
  },[attempt]);
  const jump=(id,index)=>{
    window.clearTimeout(navigationTimer.current);
    navigationTimer.current=null;
    const root=scrollRoot.current;
    const section=root.querySelector('#'+id);
    const top=index===0 ? 0 : Math.max(0,Math.min(root.scrollHeight-root.clientHeight,
      root.scrollTop+section.getBoundingClientRect().top-header.current.getBoundingClientRect().bottom));
    jumpTarget.current=Math.abs(root.scrollTop-top)>2 ? top : null;
    setActive(index);
    root.scrollTo({top,behavior:reducedMotion?'instant':'smooth'});
  };
  const leave=(index,path)=>{window.clearTimeout(navigationTimer.current);setActive(index);navigationTimer.current=window.setTimeout(()=>go(path),650)};
  const items=showroomItems(user,isDesktop);
  const select=(index)=>{
    if(index===0)jump('showroom-intro',index);
    if(index===1)jump('showroom-projects',index);
    if(index===2)jump('showroom-competitions',index);
    if(index===3)leave(index,user?user.role==='admin'?'/admin':'/dashboard':'/login');
    if(index===4&&!isDesktop)leave(index,'/download');
  };
  return <div ref={scrollRoot} className="showroom-portal-scroll">
    {intro&&<div className="kfc-intro" role="status" aria-label="K.F.C. 쇼룸에 오신 것을 환영합니다">{reducedMotion?<img className="kfc-intro-static" src="/kfc-logo.png" alt="K.F.C. 동아리 로고"/>:<GlassIconReveal logo="/kfc-logo.png" label="K.F.C. 동아리 로고" background="#f7f6f3" logoColor="#24221f" tileSize={340} logoScale={0.76} finalScale={0.82} speed={1.4} loop={false} tuning={{dispersion:0.9,colorBleed:0.5,sheen:0.8}} onComplete={()=>{window.clearTimeout(introTimer.current);introTimer.current=window.setTimeout(()=>setIntro(false),450)}}/>}<span>WE ARE K.F.C.</span><button type="button" onClick={()=>setIntro(false)} aria-label="애니메이션 건너뛰기">건너뛰기</button></div>}
      <main className="showroom-main">
        <div ref={header} className="showroom-nav-wrap"><div className="showroom-brand"><img src="/kfc-logo.png" alt="K.F.C. 동아리 로고"/><b>K.F.C. Showroom</b></div><div className="showroom-nav-scroll club-nav-scroll"><LiquidNavbar items={items} active={active} onChange={select} ariaLabel="쇼룸 메뉴" compact={false} sound={false}/></div><SunMoonThemeToggle inline/></div>
        <section className="showroom-hero" id="showroom-intro"><div className="showroom-eyebrow">WE ARE K.F.C. · 용인시청소년수련관 로봇동아리</div><h1>아이디어를 만들고,<br/><em>함께 움직입니다.</em></h1><p>K.F.C. 쇼룸에 오신 것을 환영합니다. 동아리원이 만든 로봇과 웹앱, 함께한 대회 경험을 둘러보세요.</p><div className="showroom-hero-actions"><button className="button primary" onClick={()=>jump('showroom-projects',1)}>프로젝트 둘러보기 →</button><button className="button secondary" onClick={()=>select(3)}>{user?'회원 공간으로':'회원 로그인'}</button></div><svg className="showroom-orbit" viewBox="0 0 100 100" fill="none" aria-hidden="true" focusable="false"><path d="M50 4v92M4 50h92M17 17l66 66M83 17 17 83" stroke="currentColor" strokeWidth="7"/></svg></section>
        <div className="showroom-discovery">
        <section className="showroom-section" id="showroom-projects"><div className="showroom-section-head"><div><h2>우리가 만든 것들</h2><p>폴더를 열어 동아리원의 작품을 둘러보세요.</p></div>{!loading&&!error&&<span>작품 {data.projects.length}개</span>}</div>
          {loading?<div className="showroom-empty"><LoadingIndicator text="프로젝트를 불러오고 있어요…"/></div>:error?<div className="showroom-empty" role="alert">{error}<button className="text-button" onClick={()=>setAttempt(value=>value+1)}>다시 시도</button></div>:<ShowroomFolders projects={data.projects} onOpen={setActiveFolder}/>}
        </section>
        <section className="showroom-activity" aria-label="K.F.C. 활동 분야"><article><h2>로봇 제작</h2><p>아이디어를 설계하고 실제로 움직이는 로봇으로 구현합니다.</p></article><article><h2>웹앱 개발</h2><p>동아리원이 만든 디지털 도구와 사용 경험을 소개합니다.</p></article><article><h2>대회 도전</h2><p>준비 과정과 출전 경험을 함께 기록하고 공유합니다.</p></article></section>
        </div>
        <section className="showroom-section showroom-competition-section" id="showroom-competitions"><div className="showroom-section-head"><div><h2>함께한 대회 경험</h2><p>K.F.C.가 도전한 무대를 기록합니다.</p></div></div>
          {loading?<div className="showroom-empty"><LoadingIndicator text="대회 기록을 불러오고 있어요…"/></div>:error?<div className="showroom-empty" role="alert">대회 기록을 불러오지 못했습니다.<button className="text-button" onClick={()=>setAttempt(value=>value+1)}>다시 시도</button></div>:data.competitions.length?<div className="showroom-competition-list">{data.competitions.map(c=><article key={c.id}><span className="showroom-year">{c.year}</span><div><h3>{c.title}</h3>{c.result&&<strong>{c.result}</strong>}{c.description&&<p>{c.description}</p>}{c.projectIds?.some(id=>data.projects.some(project=>project.id===id))&&<div className="showroom-competition-projects"><b>함께한 프로젝트</b>{c.projectIds.map(id=>data.projects.find(project=>project.id===id)).filter(Boolean).map(project=><button type="button" key={project.id} onClick={()=>{setFocusProjectId(project.id);setActiveFolder(project.kind)}}>{project.name} ↗</button>)}</div>}</div></article>)}</div>:<div className="showroom-empty">대회 경험이 등록되면 이곳에서 소개합니다.</div>}
        </section>
        <footer className="showroom-footer"><img src="/kfc-logo.png" alt=""/><span>K.F.C. · Korea Fun Club</span><button onClick={()=>select(3)}>{user?'회원 공간':'회원 로그인'} →</button></footer>
      </main>
    {activeFolder&&<ProjectFlipGallery key={activeFolder+'-'+focusProjectId} projects={data.projects.filter(project=>project.kind===activeFolder)} allProjects={data.projects} initialProjectId={focusProjectId} title={categories.find(folder=>folder.kind===activeFolder)?.title||'프로젝트'} onClose={()=>{setActiveFolder(null);setFocusProjectId(null)}}/>}
    {!intro&&<ShowroomChatbot go={go}/>}
  </div>;
}


