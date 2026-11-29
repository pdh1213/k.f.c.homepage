import {NimbusIcons} from '../components/ui/liquid-glass-navbar.tsx';

export const memberNavigation=[
  {id:'home',path:'/dashboard',label:'Home',title:'홈',icon:NimbusIcons.home,fx:'glow'},
  {id:'announcements',path:'/announcements',label:'Notices',title:'공지사항',icon:NimbusIcons.globe,fx:'spin'},
  {id:'calendar',path:'/calendar',label:'Calendar',title:'동아리 일정',icon:NimbusIcons.calendar,fx:'drop'},
  {id:'surveys',path:'/surveys',label:'Surveys',title:'설문',icon:NimbusIcons.checklist,fx:'pop'},
  {id:'chat',path:'/chat',label:'Chats',title:'K.F.C. Chat',icon:NimbusIcons.chat,fx:'wave'},
  {id:'teams',path:'/groups',label:'Teams',title:'내 그룹',icon:NimbusIcons.teams,fx:'glow'},
  {id:'projects',path:'/my-projects',label:'My Projects',title:'My Projects',icon:NimbusIcons.folder,fx:'pop'},
  {id:'freeform',path:'/freeform',label:'Freeform',title:'Freeform',icon:NimbusIcons.board,fx:'spin'},
  {id:'account',path:'/account',label:'My account',title:'My account',icon:NimbusIcons.user,fx:'wave'},
];

export const officerNavigation={id:'officers',path:'/officers',label:'Officers',title:'임원 공간',icon:NimbusIcons.teams,fx:'pop'};
