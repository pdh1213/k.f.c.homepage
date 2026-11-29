import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import {renderToString} from 'react-dom/server';
import {createServer} from 'vite';

test('데모 화면은 회원 API 없이 예시 화면만 렌더링한다',async()=>{
  const source=fs.readFileSync(new URL('../src/Demo.jsx',import.meta.url),'utf8');
  assert.doesNotMatch(source,/\b(?:api|fetch|supabase|localStorage)\s*[\.(]/);
  const vite=await createServer({server:{middlewareMode:true},appType:'custom'});
  try{
    const demo=await vite.ssrLoadModule('/src/Demo.jsx');
    const demoProjects=(await vite.ssrLoadModule('/src/DemoProjects.jsx')).default;
    assert.doesNotMatch(fs.readFileSync(new URL('../src/DemoProjects.jsx',import.meta.url),'utf8'),/\b(?:api|fetch|supabase|localStorage)\s*[\.(]/);
    const demoFreeform=(await vite.ssrLoadModule('/src/DemoFreeform.jsx')).default;
    assert.doesNotMatch(fs.readFileSync(new URL('../src/DemoFreeform.jsx',import.meta.url),'utf8'),/\b(?:api|fetch|supabase|localStorage)\s*[\.(]/);
    const props={go:()=>{},notify:()=>{},open:()=>{},onBack:()=>{}};
    const screens=[
      [demo.default,props,'데모 방문자'],
      [demo.DemoSurveys,props,'응답은 저장되지 않습니다'],
      [demo.DemoGroups,props,'아이디어 제작팀'],
      [demo.DemoChat,{...props,kind:'group'},'실제 연결 없음'],
      [demo.DemoChat,{...props,kind:'direct'},'실제 연결 없음'],
      [demo.DemoCalendar,props,'동아리 일정'],
      [demo.DemoNotices,props,'실제 회원 공지와 분리'],
      [demoProjects,props,'프로젝트 시작하기'],
      [demoFreeform,props,'예시 로봇 아이디어']
    ];
    for(const [Component,p,expected] of screens){
      const html=renderToString(React.createElement(Component,p));
      assert.ok(html.includes(expected),expected);
      if(Component===demo.default){
        assert.match(html,/desktop-liquid-nav/);
        assert.match(html,/Home/);
        assert.match(html,/Chats/);
        assert.match(html,/Teams/);
        assert.doesNotMatch(html,/class="sidebar"/);
      }
      if(Component===demo.DemoChat)assert.match(html,/입력 중 표시 체험/);
      if(Component===demo.DemoGroups){
        assert.match(html,/그룹 채팅/);
        assert.match(html,/1:1 대화/);
      }
      if(Component===demo.DemoSurveys||Component===demo.DemoCalendar)assert.match(html,/calendar-date-picker-trigger/);
    }
    const {GroupChat}=await vite.ssrLoadModule('/components/ui/group-chat.tsx');
    const typing=renderToString(React.createElement(GroupChat,{messages:[],channel:'테스트',members:[{id:'1',name:'나'},{id:'2',name:'팀원'}],currentUserId:'1',typing:[{id:'2',name:'팀원'}]}));
    assert.match(typing,/팀원님이 입력 중입니다/);
    assert.match(typing,/spinner_qFRN/);
  }finally{await vite.close()}
});

