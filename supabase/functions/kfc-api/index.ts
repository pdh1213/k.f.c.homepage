import { createClient } from "npm:@supabase/supabase-js@2";
import { mdmRoute } from "./mdm.ts";
const env=JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")||"{}"),serviceKey=env.default||env.service_role||Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,db=createClient(Deno.env.get("SUPABASE_URL")!,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}}),loginClient=createClient(Deno.env.get("SUPABASE_URL")!,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
const H={"content-type":"application/json","cache-control":"no-store","access-control-allow-origin":"*","access-control-allow-headers":"authorization,apikey,content-type","access-control-allow-methods":"GET,POST,PUT,PATCH,DELETE,OPTIONS"},out=(x:any,s=200)=>new Response(JSON.stringify(x),{status:s,headers:H}),bad=(message:string,status=400,code?:string)=>out({message,...(code?{code}:{})},status);
const all=async(q:any)=>{let r=await q;if(r.error)throw r.error;return r.data||[]},one=async(q:any)=>((await all(q.limit(1)))[0]||null),save=async(q:any)=>{let r=await q;if(r.error)throw r.error;return r.data},text=(v:any,n:number,k:string)=>{if(typeof v!=="string"||!v.trim()||v.trim().length>n)throw Error(k+"은(는) 1~"+n+"자로 입력해 주세요.");return v.trim()};
const sessionProfile=(row:any)=>({
  id:row.id,username:row.username,name:row.name,role:row.role,
  mustChangePassword:row.must_change_password,
  isOfficer:row.role==="admin"||!!row.is_officer,
  siteUseConsent:row.role==="admin"||!!row.site_use_consented_at,
  school:row.school,grade:row.grade,avatarData:row.avatar_data||null,
});

function validatedAvatar(value:unknown){
  if(value===null)return null;
  const prefix="data:image/jpeg;base64,";
  const invalid=()=>Object.assign(new Error("프로필 사진을 다시 선택해 주세요."),{status:400});
  if(typeof value!=="string"||!value.startsWith(prefix)||value.length>prefix.length+32768)throw invalid();
  const encoded=value.slice(prefix.length);
  if(!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))throw invalid();
  let bytes:string;
  try{bytes=atob(encoded)}catch{throw invalid()}
  if(!bytes.startsWith("\xff\xd8\xff")||!bytes.endsWith("\xff\xd9"))throw invalid();
  return value;
}

async function verifyCurrentPassword(profile:any,value:unknown){
  if(typeof value!=="string"||!value||value.length>128)return false;
  const verifier=createClient(Deno.env.get("SUPABASE_URL")!,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const result=await verifier.auth.signInWithPassword({email:profile.auth_email,password:value});
  if(result.error||!result.data.session)return false;
  await verifier.auth.signOut({scope:"local"});
  return true;
}
const safeImageTypes=new Set(["image/jpeg","image/png","image/gif","image/webp","image/avif"]);
const chatbotLink=(value:any)=>{const url=String(value||"").trim();if(!url)return "";if(url.length>500||(!/^\/(?!\/)[a-zA-Z0-9/_?=&.%#-]*$/.test(url)&&!/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:[/?#][^\s]*)?$/i.test(url)))throw Error("링크는 사이트 내부 경로 또는 HTTPS 주소로 입력해 주세요.");return url};
const chatbotRichInput=(body:any,old:any,adminId:number)=>{const link_url=chatbotLink(body.linkUrl??old?.link_url),link_label=link_url?text(body.linkLabel??old?.link_label,80,"버튼 이름"):"";const image_path=String(body.imagePath??old?.image_path??"").trim();if(image_path&&image_path!==old?.image_path&&(!image_path.startsWith(`chatbot/${adminId}/`)||image_path.includes("..")||image_path.length>400))throw Error("챗봇 사진 경로를 확인해 주세요.");return{link_url,link_label,image_path:image_path||null}};
const chatbotRichOutput=async(row:any)=>{let imageUrl="";if(row.image_path){const signed=await db.storage.from("chatbot-images").createSignedUrl(row.image_path,3600);if(!signed.error)imageUrl=signed.data?.signedUrl||""}return{imageUrl,linkLabel:row.link_label||"",linkUrl:row.link_url||""}};
const progressList=(raw:any)=>{if(!Array.isArray(raw)||raw.length>30)throw Error("진행 기록은 30개까지 입력해 주세요.");return raw.map((entry:any)=>{const date=String(entry?.date||"");if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(Date.parse(date)))throw Error("진행 기록 날짜를 확인해 주세요.");return{id:String(entry?.id||crypto.randomUUID()).slice(0,80),date,title:text(entry?.title,120,"진행 기록 제목"),content:text(entry?.content,1500,"진행 기록 내용")}})};
const collaboratorList=async(raw:any,ownerId:number)=>{if(!Array.isArray(raw)||raw.length>20)throw Error("공동 제작자는 20명까지 선택해 주세요.");const ids=[...new Set(raw.map(Number))];if(ids.some(id=>!Number.isSafeInteger(id)||id<1||id===ownerId))throw Error("공동 제작자를 확인해 주세요.");if(ids.length){const valid=await all(db.from("users").select("id").in("id",ids).eq("role","member").eq("status","approved"));if(valid.length!==ids.length)throw Error("승인된 회원만 공동 제작자로 선택할 수 있습니다.")}return ids};
const collaboratorNames=async(rows:any[])=>{const ids=[...new Set(rows.flatMap((z:any)=>z.collaborator_ids||[]))];if(!ids.length)return new Map();const users=await all(db.from("users").select("id,name").in("id",ids).eq("role","member").eq("status","approved"));return new Map(users.map((z:any)=>[z.id,z.name]))};
const projectExtra=(z:any,names:Map<any,any>)=>({phase:z.project_phase||"in_progress",collaboratorIds:z.collaborator_ids||[],collaborators:(z.collaborator_ids||[]).flatMap((id:number)=>names.has(id)?[{id,name:names.get(id)}]:[]),progressEntries:z.progress_entries||[],relatedProjectIds:z.related_project_ids||[]});
const projectModelOutput=async(z:any,includePath=false)=>{if(!z.model_path)return{modelUrl:"",...(includePath?{modelPath:""}:{})};const signed=await db.storage.from("project-models").createSignedUrl(z.model_path,3600);return{modelUrl:signed.data?.signedUrl||"",...(includePath?{modelPath:z.model_path}:{})}};
const projectModelInput=async(raw:any,ownerId:number,kind:string,oldPath="")=>{const path=String(raw||"").trim();if(kind!=="robot"){if(path)throw Error("Studio 모델은 로봇 프로젝트에만 첨부할 수 있습니다.");return null}if(!path)return null;if(path===oldPath)return path;if(path.length>300||!path.startsWith(`models/${ownerId}/`)||path.includes("..")||!/\.io$/i.test(path))throw Error("본인이 올린 Studio .io 파일을 선택해 주세요.");const found=await db.storage.from("project-models").info(path);if(found.error||!found.data||Number(found.data.size)>20971520)throw Error("Studio .io 파일을 찾을 수 없거나 20MB를 넘습니다.");return path};
const cleanProjectModel=async(path:any)=>{if(!path)return;const removed=await db.storage.from("project-models").remove([path]);if(removed.error)console.error("project model cleanup failed",removed.error.message)};
const approvedProjectIds=async(raw:any,exclude?:number)=>{if(!Array.isArray(raw)||raw.length>12)throw Error("연결할 프로젝트는 12개까지 선택해 주세요.");const ids=[...new Set(raw.map(Number))];if(ids.some(id=>!Number.isSafeInteger(id)||id<1||id===exclude))throw Error("연결할 프로젝트를 확인해 주세요.");if(ids.length){const rows=await all(db.from("showroom_projects").select("id").in("id",ids).eq("status","approved"));if(rows.length!==ids.length)throw Error("게시된 프로젝트만 연결할 수 있습니다.")}return ids};
const chatAttachmentList=(raw:any,scope:string,scopeId:number,userId:number)=>{if(raw===undefined)return[];if(!Array.isArray(raw)||raw.length>8)throw Error("파일은 한 번에 8개까지 첨부할 수 있습니다.");return raw.map((a:any)=>{const path=String(a?.path||""),name=String(a?.name||"").split("/").pop()?.split("\\").pop()?.replace(/[\u0000-\u001f]/g,"_").slice(0,180)||"",type=String(a?.type||"application/octet-stream").slice(0,120),size=Number(a?.size);if(!path.startsWith(`${scope}/${scopeId}/${userId}/`)||path.includes("..")||!name||!Number.isInteger(size)||size<1||size>26214400)throw Error("첨부 파일 정보를 확인해 주세요. 파일당 최대 25MB입니다.");return{path,name,type,size}})};
const signFiles=async(files:any[],bucket:string)=>Promise.all(files.map(async f=>{const isImage=safeImageTypes.has(f.type),{data,error}=await db.storage.from(bucket).createSignedUrl(f.path,3600,isImage?{}:{download:true});if(error)throw error;return{...f,url:data.signedUrl,isImage}}));
const formatChatMessage=async(z:any,scope:string,reply:any,reactions:any[])=>({id:z.id,userId:z.user_id,name:z.users?.name||"회원",content:z.content||"",createdAt:z.created_at,attachments:await signFiles(z.attachments||[],"chat-attachments"),reply:reply?{id:reply.id,userId:reply.user_id,name:reply.users?.name||"회원",content:reply.content||"[첨부 파일]"}:null,reactions:reactions.map(r=>({emoji:r.emoji,count:r.count,mine:r.mine}))});

const choiceTypes=new Set(["single_choice","multiple_choice","dropdown"]),pollTypes=new Set([...choiceTypes,"short_text","paragraph","linear_scale","date"]);
const isQuestionList=(v:any)=>Array.isArray(v)&&v.length>0&&v.every((q:any)=>q&&typeof q==="object"&&typeof q.id==="string"&&pollTypes.has(q.type));
const buildPollQuestions=(raw:any)=>{if(!Array.isArray(raw)||raw.length<1||raw.length>30)throw Error("설문 질문은 1~30개로 구성해 주세요.");const ids=new Set<string>();return raw.map((q:any,i:number)=>{let id=String(q.id||crypto.randomUUID());if(ids.has(id))throw Error("질문 ID가 중복되었습니다.");ids.add(id);let type=String(q.type||"");if(!pollTypes.has(type))throw Error("지원하지 않는 질문 형식입니다.");let options=choiceTypes.has(type)?(Array.isArray(q.options)?q.options.map((v:any)=>String(v).trim()).filter(Boolean):[]):[];if(choiceTypes.has(type)&&(options.length<2||options.length>30))throw Error("선택 질문은 항목을 2~30개 입력해 주세요.");let item:any={id,title:text(q.title,240,"질문"),helpText:String(q.helpText||"").trim().slice(0,2000),type,required:!!q.required};if(choiceTypes.has(type))item.options=options;if(type==="linear_scale"){item.scaleMin=Number(q.scaleMin??1);item.scaleMax=Number(q.scaleMax??5);item.minLabel=String(q.minLabel||"").trim().slice(0,60);item.maxLabel=String(q.maxLabel||"").trim().slice(0,60);if(!Number.isInteger(item.scaleMin)||!Number.isInteger(item.scaleMax)||item.scaleMin<0||item.scaleMin>1||item.scaleMax<2||item.scaleMax>10||item.scaleMax<=item.scaleMin)throw Error("선형 배율 범위는 0 또는 1부터 2~10 사이로 입력해 주세요.")}return item})};
const cleanPollAnswers=(questions:any,raw:any)=>{if(!raw||typeof raw!=="object"||Array.isArray(raw))throw Error("설문 응답을 확인해 주세요.");const allowed=new Set(questions.map((q:any)=>q.id));if(Object.keys(raw).some(k=>!allowed.has(k)))throw Error("설문에 없는 질문 응답이 포함되어 있습니다.");const result:any={};for(const q of questions){let v=raw[q.id],empty=v===undefined||v===null||v===""||(Array.isArray(v)&&v.length===0);if(empty){if(q.required)throw Error("필수 질문에 답해 주세요: "+q.title);continue}if(q.type==="short_text"||q.type==="paragraph"){if(typeof v!=="string"||v.length>(q.type==="short_text"?500:5000))throw Error("답변은 5,000자 이내로 입력해 주세요.");result[q.id]=v.trim();continue}if(q.type==="single_choice"||q.type==="dropdown"){if(typeof v!=="string"||!q.options.includes(v))throw Error("선택 항목을 확인해 주세요: "+q.title);result[q.id]=v;continue}if(q.type==="multiple_choice"){if(!Array.isArray(v)||v.length>q.options.length||v.some((x:any)=>!q.options.includes(x))||new Set(v).size!==v.length)throw Error("복수 선택 응답을 확인해 주세요: "+q.title);result[q.id]=v;continue}if(q.type==="linear_scale"){let n=Number(v);if(!Number.isInteger(n)||n<q.scaleMin||n>q.scaleMax)throw Error("평가 척도 응답을 확인해 주세요: "+q.title);result[q.id]=n;continue}if(q.type==="date"){if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v)||Number.isNaN(Date.parse(v)))throw Error("날짜 응답을 확인해 주세요: "+q.title);result[q.id]=v}}return result};
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{headers:H});
 const pth=new URL(req.url).pathname.replace(/^\/functions\/v1(?=\/|$)/,"").replace(/^\/kfc-api(?=\/|$)/,"").replace(/^\/api(?=\/|$)/,"").replace(/^\/+/,"").replace(/\/$/,""),method=req.method;let b:any={};if(["POST","PATCH","PUT"].includes(method)){try{b=await req.json();if(!b||typeof b!=="object"||Array.isArray(b))return bad("요청 내용을 확인해 주세요.")}catch{return bad("요청 내용을 확인해 주세요.")}}
 try{
 if(pth==="auth/bootstrap-admin"&&method==="POST"){
  const token=String(b.bootstrapToken||""),password=String(b.password||"");if(token.length<32||password.length<12)return bad("초기 설정 정보를 확인해 주세요.",403);
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token)),hash=Array.from(new Uint8Array(digest)).map(x=>x.toString(16).padStart(2,"0")).join("");
  const consume=await db.rpc("consume_admin_bootstrap_token",{token_sha256:hash});if(consume.error)throw consume.error;if(!consume.data)return bad("초기 관리자 설정 토큰이 만료되었거나 이미 사용되었습니다.",403);
  const existing=await one(db.from("users").select("*").or("auth_email.eq.admin@admins.kfc.invalid,username.eq.admin").eq("role","admin"));
  if(existing){const updated=await db.auth.admin.updateUserById(existing.auth_user_id,{password,email_confirm:true});if(updated.error)throw updated.error;const profile=await db.from("users").update({must_change_password:false,status:"approved"}).eq("id",existing.id);if(profile.error)throw profile.error;return out({message:"관리자 계정 설정을 갱신했습니다."});}
  const email="admin@admins.kfc.invalid",created=await db.auth.admin.createUser({email,password,email_confirm:true});if(created.error||!created.data.user)throw created.error;
  const r=await db.from("users").insert({auth_user_id:created.data.user.id,auth_email:email,username:"admin",name:"K.F.C. 관리자",age:30,school:"용인시청소년수련관",grade:"관리자",phone:"",status:"approved",role:"admin",must_change_password:false});
  if(r.error){await db.auth.admin.deleteUser(created.data.user.id);throw r.error}return out({message:"초기 관리자 계정을 만들었습니다."},201)
 }
 const bearer=req.headers.get("authorization")||"",jwt=bearer.startsWith("Bearer ")?bearer.slice(7):"";let auth:any=null,u:any=null;if(jwt){auth=(await db.auth.getUser(jwt)).data.user;if(auth){
   const columns="id,auth_email,username,name,school,grade,status,role,must_change_password,is_officer,site_use_consented_at";
   u=await one(db.from("users").select(pth==="auth/me"?columns+",avatar_data":columns).eq("auth_user_id",auth.id));
 }}
 const member=()=>{if(!u||u.status!=="approved")throw Object.assign(Error("로그인이 필요합니다."),{status:401});if(u.must_change_password)throw Object.assign(Error("계속 이용하려면 비밀번호를 먼저 변경해 주세요."),{status:403});if(u.role==="member"&&!u.site_use_consented_at)throw Object.assign(Error("사이트 이용 안내에 동의한 뒤 계속 이용해 주세요."),{status:403});return u},admin=()=>{let x=member();if(x.role!=="admin")throw Object.assign(Error("관리자 권한이 필요합니다."),{status:403});return x};
 if(pth==="auth/register"&&method==="POST"){let username=String(b.username||"").trim().toLowerCase(),password=String(b.password||""),age=Number(b.age),phone=String(b.phone||"").trim();if(b.siteUseConsent!==true)return bad("사이트 이용 안내를 읽고 동의해 주세요.");if(!/^[a-z0-9_]{4,20}$/.test(username))throw Error("아이디는 영문, 숫자, 밑줄로 4~20자 입력해 주세요.");if(password.length<10||password.length>128)throw Error("비밀번호는 10~128자로 입력해 주세요.");if(!Number.isInteger(age)||age<8||age>99)throw Error("나이는 8~99 사이의 숫자로 입력해 주세요.");if(!/^01[016789]-?\d{3,4}-?\d{4}$/.test(phone))throw Error("전화번호 형식을 확인해 주세요.");if(username==="admin"||await one(db.from("users").select("id").eq("username",username)))return bad("이미 사용 중인 아이디입니다.",409);let email=crypto.randomUUID()+"@members.kfc.invalid",c=await db.auth.admin.createUser({email,password,email_confirm:false});if(c.error||!c.data.user)throw c.error;let ins=await db.from("users").insert({auth_user_id:c.data.user.id,auth_email:email,username,name:text(b.name,40,"이름"),age,school:text(b.school,80,"학교"),grade:text(b.grade,30,"학년"),phone,status:"pending",role:"member",site_use_consented_at:new Date().toISOString()});if(ins.error){await db.auth.admin.deleteUser(c.data.user.id);throw ins.error}return out({message:"가입 신청을 접수했습니다. 관리자의 승인 후 로그인할 수 있습니다.",status:"pending"},201)}
 if(pth==="auth/login"&&method==="POST"){let x=await one(db.from("users").select("*").eq("username",String(b.username||"").toLowerCase().trim()));if(!x)return bad("아이디 또는 비밀번호를 확인해 주세요.",401);if(x.status==="pending")return bad("가입 신청이 승인 대기 중입니다. 승인 후 로그인할 수 있습니다.",403,"PENDING");if(x.status==="rejected")return bad("가입 신청이 반려되었습니다. 관리자에게 문의해 주세요.",403,"REJECTED");let r=await loginClient.auth.signInWithPassword({email:x.auth_email,password:String(b.password||"")});if(r.error||!r.data.session)return bad("아이디 또는 비밀번호를 확인해 주세요.",401);return out({user:sessionProfile(x),session:{access_token:r.data.session.access_token,refresh_token:r.data.session.refresh_token}})}
 if (/^(?:admin\/)?mdm(?:\/|$)/.test(pth)) return await mdmRoute(db, pth, method, b, admin, out);
 if(pth==="auth/me"&&method==="GET")return u?.status==="approved"?out({user:sessionProfile(u)}):bad("로그인이 필요합니다.",401);
 if(pth==="auth/site-use-consent"&&method==="POST"){if(!u||u.status!=="approved"||u.role!=="member")return bad("회원 로그인이 필요합니다.",401);if(b.accept!==true)return bad("이용 안내 동의를 확인해 주세요.");await save(db.from("users").update({site_use_consented_at:new Date().toISOString()}).eq("id",u.id));return out({message:"사이트 이용 안내에 동의했습니다."})}
 if(pth==="auth/logout"&&method==="POST"){if(!auth||!u)return bad("로그인이 필요합니다.",401);const result=await db.auth.admin.signOut(jwt,"local");if(result.error&&![401,403,404].includes(result.error.status))throw result.error;return out({message:"로그아웃했습니다."})}
 if(pth==="auth/change-password"&&method==="POST"){
   if(!u||u.status!=="approved")return bad("로그인이 필요합니다.",401);
   const password=typeof b.newPassword==="string"?b.newPassword:"";
   if(password.length<10||new TextEncoder().encode(password).length>72)return bad("새 비밀번호는 10자 이상, UTF-8 기준 72바이트 이하로 입력해 주세요.");
   if(password===b.oldPassword)return bad("현재 비밀번호와 다른 새 비밀번호를 사용해 주세요.");
   if(!await verifyCurrentPassword(u,b.oldPassword))return bad("현재 비밀번호가 일치하지 않습니다.",403);
   const updated=await db.auth.admin.updateUserById(auth.id,{password});
   if(updated.error)return bad("비밀번호를 변경하지 못했습니다. 더 강한 비밀번호로 다시 시도해 주세요.",422);
   await save(db.from("users").update({must_change_password:false}).eq("id",u.id));
   return out({message:"비밀번호를 변경했습니다. 다음 로그인부터 새 비밀번호를 사용하세요."});
 }
 if(pth==="account"&&method==="PATCH"){
   const account=member();
   let fields:Record<string,unknown>;
   try{
     fields={name:text(b.name,40,"이름"),school:text(b.school,80,"학교"),grade:text(b.grade,30,"학년"),updated_at:new Date().toISOString()};
   }catch(error){
     return bad((error as Error).message);
   }
   if("avatarData" in b)fields.avatar_data=validatedAvatar(b.avatarData);
   const result=await db.from("users").update(fields).eq("id",account.id).eq("auth_user_id",auth.id).eq("status","approved").select("*").single();
   if(result.error)throw result.error;
   return out({user:sessionProfile(result.data),message:"프로필을 저장했습니다."});
 }
 if(pth==="account/username"&&method==="PATCH"){
   const account=member();
   const username=String(b.username||"").trim().toLowerCase();
   if(!/^[a-z0-9_]{4,20}$/.test(username))return bad("아이디는 영문, 숫자, 밑줄로 4~20자 입력해 주세요.");
   if(username===account.username)return bad("현재 아이디와 다른 새 아이디를 입력해 주세요.");
   if(!await verifyCurrentPassword(account,b.currentPassword))return bad("현재 비밀번호가 일치하지 않습니다.",403);
   if(username==="admin"&&account.role!=="admin")return bad("이미 사용 중인 아이디입니다.",409);
   const result=await db.from("users").update({username,updated_at:new Date().toISOString()})
     .eq("id",account.id).eq("auth_user_id",auth.id).eq("status","approved").select("*").single();
   if(result.error?.code==="23505")return bad("이미 사용 중인 아이디입니다.",409);
   if(result.error)throw result.error;
   return out({user:sessionProfile(result.data),message:"아이디를 변경했습니다. 다음 로그인부터 새 아이디를 사용하세요."});
 }
 if(pth==="account/avatars"&&method==="GET"){
   member();
   const values=(new URL(req.url).searchParams.get("ids")||"").split(",");
   if(values.length>40||values.some(value=>!/^\d+$/.test(value)||!Number.isSafeInteger(Number(value))||Number(value)<1))return bad("프로필 요청을 확인해 주세요.");
   const rows=await all(db.from("users").select("id,avatar_data").in("id",[...new Set(values.map(Number))]).eq("status","approved").not("avatar_data","is",null));
   return out({avatars:Object.fromEntries(rows.map((row:any)=>[row.id,row.avatar_data]))});
 }
 if(["POST","PATCH","PUT","DELETE"].includes(method)&&(/^(?:direct-chats(?:\/|$)|groups\/\d+\/messages(?:\/|$))/.test(pth))){
   member();
   return bad("새 메시지와 채팅방은 https://kfcchat.vercel.app/ 에서 이용해 주세요.",410,"CHAT_MOVED");
 }
 if(pth==="demo-status"&&method==="GET"){const settings=await one(db.from("site_settings").select("demo_enabled").eq("id",true));return out({demoEnabled:!!settings?.demo_enabled})}
 if(pth==="download-status"&&method==="GET"){const installerUrl=Deno.env.get("KFC_WINDOWS_INSTALLER_URL")||"https://github.com/pdh1213/k.f.c.homepage/releases/download/windows-latest/KFC-Club-Setup.exe",portableUrl=Deno.env.get("KFC_WINDOWS_DOWNLOAD_URL")||"";return out({available:!!(installerUrl||portableUrl),installerAvailable:!!installerUrl,portableAvailable:!!portableUrl,installerUrl,portableUrl})}

 if(pth==="showroom/chatbot"&&method==="GET"){
  const [rows,knowledge]=await Promise.all([all(db.from("showroom_chatbot_faqs").select("id,question,answer,image_path,link_label,link_url").eq("active",true).order("sort_order").order("id").limit(30)),all(db.from("showroom_chatbot_knowledge").select("id,question,aliases,answer,image_path,link_label,link_url").eq("active",true).order("sort_order").order("id").limit(100))]);
  return out({faqs:await Promise.all(rows.map(async(z:any)=>({id:z.id,question:z.question,answer:z.answer,...await chatbotRichOutput(z)}))),knowledge:await Promise.all(knowledge.map(async(z:any)=>({id:z.id,question:z.question,aliases:z.aliases||[],answer:z.answer,...await chatbotRichOutput(z)})))});
 }
 if(pth==="showroom/chatbot/questions"&&method==="POST"){
  const question=text(b.question,500,"질문");
  const row=await save(db.from("showroom_chatbot_questions").insert({question}).select("ticket").single());
  return out({ticket:row.ticket,message:"질문을 관리자에게 전달했습니다. 이 브라우저에서 답변 상태를 확인할 수 있습니다."},201);
 }
 if(pth==="showroom/chatbot/questions"&&method==="GET"){
  const ticket=new URL(req.url).searchParams.get("ticket")||"";
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ticket))return bad("질문 확인 번호를 확인해 주세요.");
  const row=await one(db.from("showroom_chatbot_questions").select("question,answer,status,created_at,image_path,link_label,link_url").eq("ticket",ticket));
  return row?out({question:row.question,answer:row.answer,status:row.status,createdAt:row.created_at,...await chatbotRichOutput(row)}):bad("질문을 찾을 수 없습니다.",404);
 }

 if(pth==="showroom"&&method==="GET"){
  const [projects,competitions]=await Promise.all([
   all(db.from("showroom_projects").select("id,kind,name,description,instructions,web_url,image_path,model_path,project_phase,collaborator_ids,progress_entries,related_project_ids,created_at,users!showroom_projects_owner_id_fkey(name,status)").eq("status","approved").order("created_at",{ascending:false}).limit(100)),
   all(db.from("showroom_competitions").select("id,title,year,result,description,project_ids").eq("published",true).order("year",{ascending:false}).limit(100))
  ]);
  const names=await collaboratorNames(projects);
  return out({projects:await Promise.all(projects.map(async(z:any)=>{
   const signed=await db.storage.from("project-images").createSignedUrl(z.image_path,3600);
   return{id:z.id,kind:z.kind,name:z.name,description:z.description,instructions:z.instructions,webUrl:z.web_url,imageUrl:signed.data?.signedUrl||"",...await projectModelOutput(z),author:z.users?.status==="approved"?z.users.name:"K.F.C. 동아리원",createdAt:z.created_at,...projectExtra(z,names)};
  })),competitions:competitions.map((z:any)=>({id:z.id,title:z.title,year:z.year,result:z.result,description:z.description,projectIds:z.project_ids||[]}))});
 }
 if(pth==="my-projects"&&method==="GET"){
  const x=member();if(x.role!=="member")return bad("회원 계정으로 이용해 주세요.",403);
  const rows=await all(db.from("showroom_projects").select("id,kind,name,description,instructions,web_url,image_path,model_path,project_phase,collaborator_ids,progress_entries,related_project_ids,status,rejection_reason,created_at").eq("owner_id",x.id).order("created_at",{ascending:false}));
  const names=await collaboratorNames(rows);
  return out({projects:await Promise.all(rows.map(async(z:any)=>{const signed=await db.storage.from("project-images").createSignedUrl(z.image_path,3600);return{id:z.id,kind:z.kind,name:z.name,description:z.description,instructions:z.instructions,webUrl:z.web_url,imageUrl:signed.data?.signedUrl||"",...await projectModelOutput(z,true),status:z.status,rejectionReason:z.rejection_reason,createdAt:z.created_at,...projectExtra(z,names)}}))});
 }
 if(pth==="my-projects"&&method==="POST"){
  const x=member();if(x.role!=="member")return bad("회원 계정으로 이용해 주세요.",403);
  const kind=String(b.kind||"");if(!["robot","webapp"].includes(kind))return bad("로봇 또는 웹앱을 선택해 주세요.");
  const imagePath=String(b.imagePath||"");if(imagePath.length>300||!imagePath.startsWith("projects/"+x.id+"/")||imagePath.includes("..")||!/\.(png|jpe?g|webp|gif|avif)$/i.test(imagePath))return bad("본인이 올린 프로젝트 사진을 선택해 주세요.");
  const image=await db.storage.from("project-images").info(imagePath);if(image.error)return bad("프로젝트 사진을 찾을 수 없습니다. 다시 올려 주세요.");
  let webUrl:null|string=null,instructions="";
  if(kind==="webapp"){instructions=text(b.instructions,3000,"사용방법");if(String(b.webUrl||"").length>2000)return bad("웹앱 주소는 2,000자 이내로 입력해 주세요.");try{const url=new URL(String(b.webUrl||""));if(url.protocol!=="https:"||url.username||url.password)throw Error();webUrl=url.href}catch{return bad("웹앱 주소는 https:// 주소로 입력해 주세요.")}}
  const phase=String(b.phase||"in_progress");if(!["in_progress","completed"].includes(phase))return bad("프로젝트 진행 상태를 확인해 주세요.");
  const collaboratorIds=await collaboratorList(b.collaboratorIds||[],x.id),progressEntries=progressList(b.progressEntries||[]);
  const relatedProjectIds=await approvedProjectIds(b.relatedProjectIds||[]);
  const modelPath=await projectModelInput(b.modelPath,x.id,kind);
  const saved=await save(db.from("showroom_projects").insert({owner_id:x.id,kind,name:text(b.name,120,"프로젝트 이름"),description:text(b.description,2000,"간단한 설명"),instructions,web_url:webUrl,image_path:imagePath,model_path:modelPath,project_phase:phase,collaborator_ids:collaboratorIds,progress_entries:progressEntries,related_project_ids:relatedProjectIds}).select("id").single());
  return out({id:saved.id,message:"프로젝트 승인 신청을 접수했습니다."},201);
 }
 const ownProject=pth.match(/^my-projects\/(\d+)$/);
 if(ownProject&&["PATCH","DELETE"].includes(method)){
  const x=member();if(x.role!=="member")return bad("회원 계정으로 이용해 주세요.",403);
  const id=Number(ownProject[1]),old=await one(db.from("showroom_projects").select("*").eq("id",id).eq("owner_id",x.id));
  if(!old)return bad("본인의 프로젝트를 찾을 수 없습니다.",404);
  if(method==="DELETE"){
   const removed=await db.from("showroom_projects").delete().eq("id",id).eq("owner_id",x.id).select("id");
   if(removed.error)throw removed.error;if(!removed.data?.length)return bad("프로젝트를 찾을 수 없습니다.",404);
   const image=await db.storage.from("project-images").remove([old.image_path]);if(image.error)console.error("project image cleanup failed",image.error.message);await cleanProjectModel(old.model_path);
   return out({message:"프로젝트를 삭제했습니다."});
  }
  const kind=String(b.kind||old.kind);if(!["robot","webapp"].includes(kind))return bad("로봇 또는 웹앱을 선택해 주세요.");
  const imagePath=String(b.imagePath||old.image_path);
  if(imagePath.length>300||!imagePath.startsWith("projects/"+x.id+"/")||imagePath.includes("..")||!/\.(png|jpe?g|webp|gif|avif)$/i.test(imagePath))return bad("본인이 올린 프로젝트 사진을 선택해 주세요.");
  if(imagePath!==old.image_path){const image=await db.storage.from("project-images").info(imagePath);if(image.error)return bad("프로젝트 사진을 찾을 수 없습니다. 다시 올려 주세요.")}
  let webUrl:null|string=null,instructions="";
  if(kind==="webapp"){
   instructions=text(b.instructions,3000,"사용방법");if(String(b.webUrl||"").length>2000)return bad("웹앱 주소는 2,000자 이내로 입력해 주세요.");
   try{const url=new URL(String(b.webUrl||""));if(url.protocol!=="https:"||url.username||url.password)throw Error();webUrl=url.href}catch{return bad("웹앱 주소는 https:// 주소로 입력해 주세요.")}
  }
  const phase=String(b.phase||old.project_phase||"in_progress");if(!["in_progress","completed"].includes(phase))return bad("프로젝트 진행 상태를 확인해 주세요.");
  const collaboratorIds=await collaboratorList(b.collaboratorIds??old.collaborator_ids??[],x.id),progressEntries=progressList(b.progressEntries??old.progress_entries??[]);
  const relatedProjectIds=await approvedProjectIds(b.relatedProjectIds??old.related_project_ids??[],id);
  const modelPath=await projectModelInput(b.modelPath===undefined?old.model_path:b.modelPath,x.id,kind,old.model_path||"");
  const changed=await db.from("showroom_projects").update({kind,name:text(b.name,120,"프로젝트 이름"),description:text(b.description,2000,"간단한 설명"),instructions,web_url:webUrl,image_path:imagePath,model_path:modelPath,project_phase:phase,collaborator_ids:collaboratorIds,progress_entries:progressEntries,related_project_ids:relatedProjectIds,status:"pending",rejection_reason:"",reviewed_at:null,reviewed_by:null}).eq("id",id).eq("owner_id",x.id).select("id");
  if(changed.error)throw changed.error;if(!changed.data?.length)return bad("프로젝트를 찾을 수 없습니다.",404);
  if(imagePath!==old.image_path){const image=await db.storage.from("project-images").remove([old.image_path]);if(image.error)console.error("project image cleanup failed",image.error.message)}if(modelPath!==old.model_path)await cleanProjectModel(old.model_path);
  return out({message:"수정 내용을 저장했습니다. 다시 승인 대기 상태로 전환되었습니다."});
 }

 // Project workspaces are private plans. Publishing still uses the existing showroom approval flow.
 if(pth==="project-workspaces"&&method==="GET"){
  const x=member();if(x.role!=="member")return bad("회원 계정으로 이용해 주세요.",403);
  const owned=await all(db.from("project_workspaces").select("*").eq("owner_id",x.id));
  const shared=await all(db.from("project_workspaces").select("*").contains("collaborator_ids",[x.id]));
  const rows=[...new Map([...owned,...shared].map((row:any)=>[row.id,row])).values()].sort((a:any,b:any)=>b.created_at.localeCompare(a.created_at));
  return out({workspaces:rows.map((z:any)=>({id:z.id,ownerId:z.owner_id,name:z.name,kind:z.kind,phase:z.phase,collaboratorIds:z.collaborator_ids,boardId:z.board_id,groupId:z.group_id,showroomProjectId:z.showroom_project_id,createdAt:z.created_at}))});
 }
 if(pth==="project-workspaces"&&method==="POST"){
  const x=member();if(x.role!=="member")return bad("회원 계정으로 이용해 주세요.",403);
  const name=text(b.name,120,"프로젝트 이름"),kind=String(b.kind||""),phase=String(b.phase||"in_progress");
  if(!["robot","webapp"].includes(kind)||!["in_progress","completed"].includes(phase))return bad("프로젝트 종류와 진행 상태를 확인해 주세요.");
  const collaborators=await collaboratorList(b.collaboratorIds||[],x.id);
  let boardId:null|number=null,groupId:null|number=null;
  if(b.boardMode==="connect"){
   boardId=Number(b.boardId);const board=await one(db.from("freeform_boards").select("id,owner_id,member_ids").eq("id",boardId));
   if(!board||!(board.owner_id===x.id||(board.member_ids||[]).includes(x.id)))return bad("연결할 Freeform 보드에 접근할 수 없습니다.",403);
   if(board.owner_id===x.id){const members=[...new Set([...(board.member_ids||[]),...collaborators])];await save(db.from("freeform_boards").update({member_ids:members,updated_at:new Date().toISOString()}).eq("id",boardId))}
   else if(collaborators.some(id=>id!==board.owner_id&&!(board.member_ids||[]).includes(id)))return bad("기존 보드의 공동 개발자를 먼저 초대해 주세요.");
  }else if(b.boardMode==="new"){
   const board=await save(db.from("freeform_boards").insert({name:name+" 아이디어",owner_id:x.id,member_ids:collaborators}).select("id").single());boardId=board.id;
  }else if(b.boardMode!=="none")return bad("Freeform 선택을 확인해 주세요.");
  if(b.groupMode==="connect"){
   groupId=Number(b.groupId);const group=await one(db.from("groups").select("id,created_by").eq("id",groupId).eq("active",true));
   const assigned=group&&await one(db.from("group_members").select("user_id").eq("group_id",groupId).eq("user_id",x.id));
   if(!assigned)return bad("연결할 그룹 채팅방에 배정되어 있지 않습니다.",403);
   if(collaborators.length){const existing=await all(db.from("group_members").select("user_id").eq("group_id",groupId).in("user_id",collaborators));const missing=collaborators.filter(id=>!existing.some((z:any)=>z.user_id===id));if(missing.length&&group.created_by!==x.id)return bad("기존 그룹에 공동 개발자를 먼저 배정해 주세요.");if(missing.length)await save(db.from("group_members").insert(missing.map((user_id:number)=>({group_id:groupId,user_id}))))}
  }else if(b.groupMode==="new"){
   const group=await save(db.from("groups").insert({name:name+" 팀",description:"프로젝트 협업 채팅방",created_by:x.id}).select("id").single());
   groupId=group.id;await save(db.from("group_members").insert([x.id,...collaborators].map((user_id:number)=>({group_id:groupId,user_id}))));
  }else if(b.groupMode!=="none")return bad("그룹 채팅 선택을 확인해 주세요.");
  const row=await save(db.from("project_workspaces").insert({owner_id:x.id,name,kind,phase,collaborator_ids:collaborators,board_id:boardId,group_id:groupId}).select("id,board_id,group_id").single());
  return out({workspace:{id:row.id,boardId:row.board_id,groupId:row.group_id},message:"프로젝트 작업 공간을 만들었습니다."},201);
 }
 const workspaceMatch=pth.match(/^project-workspaces\/(\d+)$/);
 if(workspaceMatch&&["PATCH","DELETE"].includes(method)){
  const x=member(),id=Number(workspaceMatch[1]);const old=await one(db.from("project_workspaces").select("*").eq("id",id).eq("owner_id",x.id));
  if(!old)return bad("본인의 프로젝트 작업 공간을 찾을 수 없습니다.",404);
  if(method==="DELETE"){await save(db.from("project_workspaces").delete().eq("id",id));return out({message:"프로젝트 작업 공간을 삭제했습니다."})}
  const patch:any={updated_at:new Date().toISOString()};
  if(b.name!==undefined)patch.name=text(b.name,120,"프로젝트 이름");
  if(b.phase!==undefined){if(!["in_progress","completed"].includes(b.phase))return bad("진행 상태를 확인해 주세요.");patch.phase=b.phase}
  if(b.showroomProjectId!==undefined){const projectId=Number(b.showroomProjectId);if(!await one(db.from("showroom_projects").select("id").eq("id",projectId).eq("owner_id",x.id)))return bad("본인의 쇼룸 작품만 연결할 수 있습니다.",403);patch.showroom_project_id=projectId}
  await save(db.from("project_workspaces").update(patch).eq("id",id));return out({message:"프로젝트 작업 공간을 저장했습니다."});
 }
 if(pth==="freeform"&&method==="GET"){
  const x=member();if(x.role!=="member")return bad("회원 계정으로 이용해 주세요.",403);
  const owned=await all(db.from("freeform_boards").select("*").eq("owner_id",x.id));
  const shared=await all(db.from("freeform_boards").select("*").contains("member_ids",[x.id]));
  const boards=[...new Map([...owned,...shared].map((z:any)=>[z.id,z])).values()].sort((a:any,b:any)=>b.updated_at.localeCompare(a.updated_at));
  return out({boards:boards.map((z:any)=>({id:z.id,name:z.name,ownerId:z.owner_id,memberIds:z.member_ids,updatedAt:z.updated_at}))});
 }
 if(pth==="freeform"&&method==="POST"){
  const x=member();if(x.role!=="member")return bad("회원 계정으로 이용해 주세요.",403);
  const memberIds=await collaboratorList(b.memberIds||[],x.id);
  const z=await save(db.from("freeform_boards").insert({name:text(b.name,120,"보드 이름"),owner_id:x.id,member_ids:memberIds}).select("id").single());
  return out({board:{id:z.id},message:"Freeform 보드를 만들었습니다."},201);
 }
 const boardMatch=pth.match(/^freeform\/(\d+)(?:\/items(?:\/(\d+))?)?$/);
 if(boardMatch){
  const x=member(),id=Number(boardMatch[1]),itemId=boardMatch[2]?Number(boardMatch[2]):0;
  const board=await one(db.from("freeform_boards").select("*").eq("id",id));
  if(!board||!(x.role==="admin"||board.owner_id===x.id||(board.member_ids||[]).includes(x.id)))return bad("이 Freeform 보드에 접근할 권한이 없습니다.",403);
  const isItems=pth.includes("/items");
  if(x.role==="admin"&&method!=="GET")return bad("관리자는 이 보드를 읽기 전용으로 열람합니다.",403);
  if(!isItems&&method==="GET"){const rows=await all(db.from("freeform_items").select("*").eq("board_id",id).order("id"));return out({board:{id:board.id,name:board.name,ownerId:board.owner_id,memberIds:board.member_ids},items:await Promise.all(rows.map(async(z:any)=>{let imageUrl="";if(z.item_type==="image"){const signed=await db.storage.from("freeform-images").createSignedUrl(z.content,3600);imageUrl=signed.data?.signedUrl||""}return{id:z.id,type:z.item_type,content:z.item_type==="image"?"":z.content,imageUrl,x:z.x,y:z.y,color:z.color,updatedAt:z.updated_at}}))})}
  if(!isItems&&method==="PATCH"&&board.owner_id===x.id){const memberIds=b.memberIds===undefined?board.member_ids:await collaboratorList(b.memberIds,x.id);await save(db.from("freeform_boards").update({name:b.name===undefined?board.name:text(b.name,120,"보드 이름"),member_ids:memberIds,updated_at:new Date().toISOString()}).eq("id",id));return out({message:"보드를 저장했습니다."})}
  if(!isItems&&method==="DELETE"&&board.owner_id===x.id){const images=await all(db.from("freeform_items").select("content").eq("board_id",id).eq("item_type","image"));await save(db.from("freeform_boards").delete().eq("id",id));if(images.length)await db.storage.from("freeform-images").remove(images.map((z:any)=>z.content));return out({message:"보드를 삭제했습니다."})}
  if(isItems&&method==="POST"&&!itemId){const type=String(b.type||"note"),content=String(b.content||"").trim();if(!["note","link","shape","image"].includes(type)||!content||content.length>4000)return bad("보드 항목을 확인해 주세요.");if(type==="link"){try{if(new URL(content).protocol!=="https:")throw Error()}catch{return bad("링크는 HTTPS 주소로 입력해 주세요.")}}if(type==="image"){if(!content.startsWith(`freeform/${id}/${x.id}/`)||content.includes(".."))return bad("본인이 올린 보드 사진만 추가할 수 있습니다.");const image=await db.storage.from("freeform-images").info(content);if(image.error)return bad("사진 파일을 찾을 수 없습니다.")}const color=["cream","blue","pink","green"].includes(b.color)?b.color:"cream";const z=await save(db.from("freeform_items").insert({board_id:id,item_type:type,content,x:Math.max(0,Math.min(5000,Number(b.x)||80)),y:Math.max(0,Math.min(5000,Number(b.y)||80)),color,created_by:x.id}).select("*").single());return out({item:{id:z.id,type:z.item_type,x:z.x,y:z.y,color:z.color},message:"아이디어를 추가했습니다."},201)}
  if(isItems&&itemId&&["PATCH","DELETE"].includes(method)){const old=await one(db.from("freeform_items").select("id,item_type,content").eq("id",itemId).eq("board_id",id));if(!old)return bad("보드 항목을 찾을 수 없습니다.",404);if(method==="DELETE"){await save(db.from("freeform_items").delete().eq("id",itemId));if(old.item_type==="image")await db.storage.from("freeform-images").remove([old.content]);return out({message:"항목을 삭제했습니다."})}const patch:any={updated_at:new Date().toISOString()};if(b.content!==undefined){if(old.item_type==="image")return bad("사진은 삭제한 뒤 다시 추가해 주세요.");patch.content=String(b.content).trim();if(!patch.content||patch.content.length>4000)return bad("내용은 1~4000자로 입력해 주세요.");if(old.item_type==="link"){try{if(new URL(patch.content).protocol!=="https:")throw Error()}catch{return bad("링크는 HTTPS 주소로 입력해 주세요.")}}}if(b.x!==undefined){patch.x=Number(b.x);if(!Number.isInteger(patch.x)||patch.x<0||patch.x>5000)return bad("위치를 확인해 주세요.")}if(b.y!==undefined){patch.y=Number(b.y);if(!Number.isInteger(patch.y)||patch.y<0||patch.y>5000)return bad("위치를 확인해 주세요.")}if(b.color!==undefined){if(!["cream","blue","pink","green"].includes(b.color))return bad("색상을 확인해 주세요.");patch.color=b.color}await save(db.from("freeform_items").update(patch).eq("id",itemId).eq("board_id",id));return out({message:"아이디어를 저장했습니다."})}
  return bad("이 작업을 수행할 권한이 없습니다.",403);
 }
 if(pth==="notice-popups"&&method==="GET"){const x=member();if(x.role==="admin")return out({popups:[]});const rows=await all(db.from("notice_popups").select("id,title,content,link_type,link_url,target_id").eq("active",true).order("created_at",{ascending:false}).limit(20));return out({popups:rows.map((z:any)=>({id:z.id,title:z.title,content:z.content,linkType:z.link_type,linkUrl:z.link_url,targetId:z.target_id}))})}
 if(pth==="announcements"&&method==="GET"){member();let rows=await all(db.from("announcements").select("*").eq("published",true).order("created_at",{ascending:false}));return out({announcements:await Promise.all(rows.map(async(z:any)=>({id:z.id,title:z.title,content:z.content,published:z.published,createdAt:z.created_at,images:await signFiles((z.image_paths||[]).map((path:string)=>({path,name:path.split("/").pop(),type:path.match(/\.png$/i)?"image/png":path.match(/\.gif$/i)?"image/gif":path.match(/\.webp$/i)?"image/webp":path.match(/\.avif$/i)?"image/avif":"image/jpeg",size:0})),"announcement-images")})))})}
 if(pth==="events"&&method==="GET"){member();let x=await all(db.from("events").select("*").order("start_at"));return out({events:x.map((v:any)=>({id:v.id,title:v.title,description:v.description,startAt:v.start_at,endAt:v.end_at}))})}
 if(pth==="polls"&&method==="GET"){let x=member(),[a,v]=await Promise.all([all(db.from("polls").select("*").order("created_at",{ascending:false})),all(db.from("poll_votes").select("poll_id,option_index,responses_json").eq("user_id",x.id))]);return out({polls:a.map((z:any)=>{let vote=v.find((r:any)=>r.poll_id===z.id),structured=isQuestionList(z.options_json);return{id:z.id,question:z.question,description:z.description||"",options:structured?[]:z.options_json,questions:structured?z.options_json:null,closed:z.closed,myVote:vote?.option_index??null,myAnswers:vote?.responses_json??null,createdAt:z.created_at}})})}
 let m=pth.match(/^polls\/(\d+)\/vote$/);if(m&&method==="POST"){let x=member(),p=await one(db.from("polls").select("*").eq("id",+m[1]));if(!p)return bad("설문을 찾을 수 없습니다.",404);if(p.closed)return bad("마감된 설문입니다.");let structured=isQuestionList(p.options_json),row:any={poll_id:p.id,user_id:x.id,option_index:null};if(structured){row.responses_json=cleanPollAnswers(p.options_json,b.answers)}else{let choice=Number(b.optionIndex);if(!Number.isInteger(choice)||choice<0||choice>=p.options_json.length)return bad("선택 항목을 확인해 주세요.");row.option_index=choice;row.responses_json=null}let r=await db.from("poll_votes").insert(row);if(r.error?.code==="23505")return bad("이미 응답한 설문입니다.",409);if(r.error)throw r.error;return out({message:"응답을 저장했습니다."})}
 if(pth==="groups"&&method==="GET"){let x=member(),g=await all(db.from("groups").select("*").eq("active",true).order("updated_at",{ascending:false})),members=x.role==="admin"?[]:await all(db.from("group_members").select("group_id").eq("user_id",x.id)),allowed=x.role==="admin"?g:g.filter((v:any)=>members.some((q:any)=>q.group_id===v.id));return out({groups:await Promise.all(allowed.map(async(v:any)=>({id:v.id,name:v.name,description:v.description,active:v.active,members:(await all(db.from("group_members").select("users(id,name,status)").eq("group_id",v.id))).flatMap((q:any)=>q.users?.status==="approved"?[{id:q.users.id,name:q.users.name}]:[])})))})}
 m=pth.match(/^groups\/(\d+)(?:\/(messages|events|todos)(?:\/(\d+)(?:\/(reactions))?)?)?$/);if(m){let gid=+m[1],kind=m[2],id=+(m[3]||0),tail=m[4],x=member(),g=await one(db.from("groups").select("*").eq("id",gid).eq("active",true));if(!g)return bad("그룹을 찾을 수 없습니다.",404);if(x.role!=="admin"&&!await one(db.from("group_members").select("group_id").eq("group_id",gid).eq("user_id",x.id)))return bad("이 그룹에 접근할 권한이 없습니다.",403);
 if(!kind&&method==="GET")return out({group:{id:g.id,name:g.name,description:g.description,active:g.active}});
 if(kind==="messages"&&id&&tail==="reactions"&&method==="POST"){if(!await one(db.from("messages").select("id").eq("id",id).eq("group_id",gid)))return bad("메시지를 찾을 수 없습니다.",404);const emoji=String(b.emoji||"");if(!["👍","❤️","😂","😮","👏","🚀"].includes(emoji))return bad("지원하지 않는 리액션입니다.");const existing=await one(db.from("chat_reactions").select("id").eq("group_message_id",id).eq("user_id",x.id).eq("emoji",emoji));if(existing)await db.from("chat_reactions").delete().eq("id",existing.id);else await save(db.from("chat_reactions").insert({group_message_id:id,user_id:x.id,emoji}));return out({message:"리액션을 저장했습니다."})}
 if(kind==="messages"&&method==="GET"&&!id){let after=Number(new URL(req.url).searchParams.get("after")||0),v=await all(db.from("messages").select("id,group_id,user_id,content,attachments,reply_to_id,created_at,users(name)").eq("group_id",gid).gt("id",after).order("id",{ascending:false}).limit(200));v.reverse();let ids=v.map((z:any)=>z.id),replyIds=[...new Set(v.map((z:any)=>z.reply_to_id).filter(Boolean))],[replies,reactions]=await Promise.all([replyIds.length?all(db.from("messages").select("id,user_id,content,users(name)").in("id",replyIds)):[],ids.length?all(db.from("chat_reactions").select("group_message_id,user_id,emoji").in("group_message_id",ids)):[]]);let messages=await Promise.all(v.map(async(z:any)=>{let own=reactions.filter((r:any)=>r.group_message_id===z.id),emojis=[...new Set(own.map((r:any)=>r.emoji))],summary=emojis.map((emoji:string)=>({emoji,count:own.filter((r:any)=>r.emoji===emoji).length,mine:own.some((r:any)=>r.emoji===emoji&&r.user_id===x.id)}));return await formatChatMessage(z,"group",replies.find((r:any)=>r.id===z.reply_to_id),summary)}));return out({messages})}
 if(kind==="messages"&&method==="POST"&&!id){let attachments=chatAttachmentList(b.attachments,"group",gid,x.id),content=String(b.content||"").trim();if(content.length>2000||(!content&&!attachments.length))return bad("메시지를 입력하거나 파일을 첨부해 주세요. 메시지는 2,000자까지 입력할 수 있습니다.");let replyToId=b.replyToId?Number(b.replyToId):null;if(replyToId&&!await one(db.from("messages").select("id").eq("id",replyToId).eq("group_id",gid)))return bad("답장 대상 메시지를 찾을 수 없습니다.",404);let v=await save(db.from("messages").insert({group_id:gid,user_id:x.id,content,attachments,reply_to_id:replyToId}).select("id,group_id,user_id,content,attachments,reply_to_id,created_at,users(name)").single());let reply=replyToId?await one(db.from("messages").select("id,user_id,content,users(name)").eq("id",replyToId)):null;return out({message:await formatChatMessage(v,"group",reply,[])},201)}
 if(kind==="events"&&method==="GET"){let v=await all(db.from("group_events").select("*").eq("group_id",gid).order("start_at"));return out({events:v.map((z:any)=>({id:z.id,title:z.title,description:z.description,startAt:z.start_at,endAt:z.end_at}))})}
 if(kind==="events"&&["POST","PATCH","DELETE"].includes(method)){let old=id?await one(db.from("group_events").select("*").eq("id",id).eq("group_id",gid)):null;if(method!=="POST"&&!old)return bad("그룹 일정을 찾을 수 없습니다.",404);if(old&&x.role!=="admin"&&old.created_by!==x.id)return bad("작성자 또는 관리자만 수정할 수 있습니다.",403);if(method==="DELETE"){await db.from("group_events").delete().eq("id",id);return out({message:"그룹 일정을 삭제했습니다."})}let v={group_id:gid,title:text(b.title,100,"일정 제목"),description:String(b.description||""),start_at:new Date(b.startAt).toISOString(),end_at:new Date(b.endAt).toISOString(),created_by:x.id};if(v.end_at<v.start_at)return bad("종료 시간은 시작 시간보다 늦어야 합니다.");let r=method==="POST"?await save(db.from("group_events").insert(v).select("*").single()):await save(db.from("group_events").update(v).eq("id",id).select("*").single());return out({event:{id:r.id,title:r.title,description:r.description,startAt:r.start_at,endAt:r.end_at}},method==="POST"?201:200)}
 if(kind==="todos"&&method==="GET"){let v=await all(db.from("todos").select("*").eq("group_id",gid).order("done").order("created_at",{ascending:false}));return out({todos:v.map((z:any)=>({id:z.id,groupId:gid,title:z.title,description:z.description,done:z.done,createdAt:z.created_at,updatedAt:z.updated_at}))})}
 if(kind==="todos"&&["POST","PATCH","DELETE"].includes(method)){if(method==="DELETE"){await db.from("todos").delete().eq("group_id",gid).eq("id",id);return out({message:"할 일을 삭제했습니다."})}let v:any={group_id:gid,title:text(b.title,120,"할 일"),description:String(b.description||""),done:!!b.done,updated_by:x.id};if(method==="POST")v.created_by=x.id;let r=method==="POST"?await save(db.from("todos").insert(v).select("*").single()):await save(db.from("todos").update(v).eq("group_id",gid).eq("id",id).select("*").single());return out({todo:{id:r.id,groupId:gid,title:r.title,description:r.description,done:r.done,createdAt:r.created_at,updatedAt:r.updated_at}},method==="POST"?201:200)}
 }
 if(pth==="directory"&&method==="GET"){let x=member(),rows=await all(db.from("users").select("id,name").eq("role","member").eq("status","approved").neq("id",x.id).order("name"));return out({members:rows})}
 if(pth==="direct-chats"&&method==="GET"){let x=member();if(x.role!=="member")return out({chats:[]});let memberships=await all(db.from("direct_chat_members").select("chat_id").eq("user_id",x.id));let chats=await Promise.all(memberships.map(async(v:any)=>{let c=await one(db.from("direct_chats").select("*").eq("id",v.chat_id));if(!c)return null;let otherId=c.member_low_id===x.id?c.member_high_id:c.member_low_id,peer=await one(db.from("users").select("id,name").eq("id",otherId).eq("status","approved"));if(!peer)return null;let last=await one(db.from("direct_messages").select("content,created_at").eq("chat_id",c.id).order("id",{ascending:false}));return{id:c.id,name:peer.name,memberId:peer.id,lastMessage:last?.content||"",updatedAt:last?.created_at||c.created_at}}));return out({chats:chats.filter(Boolean).sort((a:any,b:any)=>b.updatedAt.localeCompare(a.updatedAt))})}
 if(pth==="direct-chats"&&method==="POST"){let x=member(),memberId=Number(b.memberId);if(x.role!=="member"||!Number.isInteger(memberId)||memberId===x.id)return bad("대화를 시작할 회원을 선택해 주세요.");let peer=await one(db.from("users").select("id").eq("id",memberId).eq("role","member").eq("status","approved"));if(!peer)return bad("승인된 회원만 1:1 대화를 시작할 수 있습니다.",404);let low=Math.min(x.id,memberId),high=Math.max(x.id,memberId),c=await one(db.from("direct_chats").select("*").eq("member_low_id",low).eq("member_high_id",high));if(!c){let created=await db.from("direct_chats").insert({member_low_id:low,member_high_id:high}).select("*").single();if(created.error?.code==="23505")c=await one(db.from("direct_chats").select("*").eq("member_low_id",low).eq("member_high_id",high));else if(created.error)throw created.error;else c=created.data}await save(db.from("direct_chat_members").upsert([{chat_id:c.id,user_id:low},{chat_id:c.id,user_id:high}],{onConflict:"chat_id,user_id",ignoreDuplicates:true}));return out({chat:{id:c.id,name:(await one(db.from("users").select("name").eq("id",memberId))).name,memberId}},201)}
 
  m=pth.match(/^direct-chats\/(\d+)\/messages(?:\/(\d+)(?:\/(reactions))?)?$/);if(m){let x=member(),chatId=Number(m[1]),id=Number(m[2]||0),tail=m[3],chat=await one(db.from("direct_chats").select("*").eq("id",chatId));if(!chat||!await one(db.from("direct_chat_members").select("user_id").eq("chat_id",chatId).eq("user_id",x.id)))return bad("이 1:1 대화에 접근할 권한이 없습니다.",403);if(id&&tail==="reactions"&&method==="POST"){if(!await one(db.from("direct_messages").select("id").eq("id",id).eq("chat_id",chatId)))return bad("메시지를 찾을 수 없습니다.",404);let emoji=String(b.emoji||"");if(!["👍","❤️","😂","😮","👏","🚀"].includes(emoji))return bad("지원하지 않는 리액션입니다.");let existing=await one(db.from("chat_reactions").select("id").eq("direct_message_id",id).eq("user_id",x.id).eq("emoji",emoji));if(existing)await db.from("chat_reactions").delete().eq("id",existing.id);else await save(db.from("chat_reactions").insert({direct_message_id:id,user_id:x.id,emoji}));return out({message:"리액션을 저장했습니다."})}if(method==="GET"&&!id){let after=Number(new URL(req.url).searchParams.get("after")||0),v=await all(db.from("direct_messages").select("id,chat_id,user_id,content,attachments,reply_to_id,created_at,users(name)").eq("chat_id",chatId).gt("id",after).order("id",{ascending:false}).limit(200));v.reverse();let ids=v.map((z:any)=>z.id),replyIds=[...new Set(v.map((z:any)=>z.reply_to_id).filter(Boolean))],[replies,reactions]=await Promise.all([replyIds.length?all(db.from("direct_messages").select("id,user_id,content,users(name)").in("id",replyIds)):[],ids.length?all(db.from("chat_reactions").select("direct_message_id,user_id,emoji").in("direct_message_id",ids)):[]]);let messages=await Promise.all(v.map(async(z:any)=>{let own=reactions.filter((r:any)=>r.direct_message_id===z.id),emojis=[...new Set(own.map((r:any)=>r.emoji))],summary=emojis.map((emoji:string)=>({emoji,count:own.filter((r:any)=>r.emoji===emoji).length,mine:own.some((r:any)=>r.emoji===emoji&&r.user_id===x.id)}));return await formatChatMessage(z,"direct",replies.find((r:any)=>r.id===z.reply_to_id),summary)}));return out({messages})}if(method==="POST"&&!id){let attachments=chatAttachmentList(b.attachments,"direct",chatId,x.id),content=String(b.content||"").trim();if(content.length>2000||(!content&&!attachments.length))return bad("메시지를 입력하거나 파일을 첨부해 주세요.");let replyToId=b.replyToId?Number(b.replyToId):null;if(replyToId&&!await one(db.from("direct_messages").select("id").eq("id",replyToId).eq("chat_id",chatId)))return bad("답장 대상 메시지를 찾을 수 없습니다.",404);let v=await save(db.from("direct_messages").insert({chat_id:chatId,user_id:x.id,content,attachments,reply_to_id:replyToId}).select("id,chat_id,user_id,content,attachments,reply_to_id,created_at,users(name)").single()),reply=replyToId?await one(db.from("direct_messages").select("id,user_id,content,users(name)").eq("id",replyToId)):null;return out({message:await formatChatMessage(v,"direct",reply,[])},201)}return bad("요청 방식을 확인해 주세요.",405)}m=pth.match(/^executive\/(meetings|notes|credentials)(?:\/(\d+))?$/);if(m){let x=member(),key=m[1],id=Number(m[2]||0);if(x.role!=="admin"&&!x.is_officer)return bad("임원 권한이 필요합니다.",403);const table=key==="meetings"?"executive_meetings":key==="notes"?"executive_notes":"executive_credentials";const map=(z:any)=>key==="meetings"?{id:z.id,title:z.title,description:z.description,startAt:z.start_at,createdAt:z.created_at}:key==="notes"?{id:z.id,title:z.title,content:z.content,createdAt:z.created_at}:{id:z.id,label:z.label,username:z.username,password:z.password,createdAt:z.created_at};const decrypt=async(z:any)=>{const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode("kfc-executive-credentials:"+serviceKey)),keyObj=await crypto.subtle.importKey("raw",digest,{name:"AES-GCM"},false,["decrypt"]);const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:Uint8Array.from(atob(z.password_iv),(c)=>c.charCodeAt(0))},keyObj,Uint8Array.from(atob(z.password_ciphertext),(c)=>c.charCodeAt(0)));return new TextDecoder().decode(plain)};if(method==="GET"){let rows=await all(db.from(table).select("*").order("created_at",{ascending:false}));if(key==="meetings")rows.sort((a:any,b:any)=>a.start_at.localeCompare(b.start_at));if(key==="credentials")for(const row of rows)row.password=await decrypt(row);return out({[key]:rows.map(map)})}if(method==="POST"){let row:any={created_by:x.id};if(key==="meetings"){row.title=text(b.title,120,"회의 제목");row.description=String(b.description||"").slice(0,4000);row.start_at=new Date(b.startAt).toISOString()}else if(key==="notes"){row.title=text(b.title,120,"메모 제목");row.content=text(b.content,10000,"메모 내용")}else{row.label=text(b.label,120,"계정 이름");row.username=String(b.username||"").trim().slice(0,160);let password=text(b.password,500,"비밀번호"),digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode("kfc-executive-credentials:"+serviceKey)),keyObj=await crypto.subtle.importKey("raw",digest,{name:"AES-GCM"},false,["encrypt"]),iv=crypto.getRandomValues(new Uint8Array(12)),cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},keyObj,new TextEncoder().encode(password));row.password_iv=btoa(String.fromCharCode(...iv));row.password_ciphertext=btoa(String.fromCharCode(...new Uint8Array(cipher)))}let saved=await save(db.from(table).insert(row).select("*").single());if(key==="credentials")saved.password=await decrypt(saved);return out({[key.slice(0,-1)]:map(saved)},201)}if(method==="DELETE"&&id){let removed=await db.from(table).delete().eq("id",id).select("id");if(removed.error)throw removed.error;if(!removed.data?.length)return bad("항목을 찾을 수 없습니다.",404);return out({message:"삭제했습니다."})}if(method==="PATCH"&&id){let old=await one(db.from(table).select("*").eq("id",id));if(!old)return bad("항목을 찾을 수 없습니다.",404);let row:any={};if(key==="meetings"){if(b.title!==undefined)row.title=text(b.title,120,"회의 제목");if(b.description!==undefined)row.description=String(b.description).slice(0,4000);if(b.startAt!==undefined)row.start_at=new Date(b.startAt).toISOString()}else if(key==="notes"){if(b.title!==undefined)row.title=text(b.title,120,"메모 제목");if(b.content!==undefined)row.content=text(b.content,10000,"메모 내용")}else{if(b.label!==undefined)row.label=text(b.label,120,"계정 이름");if(b.username!==undefined)row.username=String(b.username).trim().slice(0,160);if(b.password){let password=text(b.password,500,"비밀번호"),digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode("kfc-executive-credentials:"+serviceKey)),keyObj=await crypto.subtle.importKey("raw",digest,{name:"AES-GCM"},false,["encrypt"]),iv=crypto.getRandomValues(new Uint8Array(12)),cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},keyObj,new TextEncoder().encode(password));row.password_iv=btoa(String.fromCharCode(...iv));row.password_ciphertext=btoa(String.fromCharCode(...new Uint8Array(cipher)))}}let saved=await save(db.from(table).update(row).eq("id",id).select("*").single());if(key==="credentials")saved.password=await decrypt(saved);return out({[key.slice(0,-1)]:map(saved)})}return bad("요청 방식을 확인해 주세요.",405)}
 if(pth.startsWith("admin/")){let a=admin(),s=pth.slice(6);
 if(s==="monitor"&&method==="GET"){
  const [direct,groups,boards,workspaces]=await Promise.all([all(db.from("direct_chats").select("id,member_low_id,member_high_id,created_at").order("created_at",{ascending:false}).limit(200)),all(db.from("groups").select("id,name,active,created_at").order("created_at",{ascending:false}).limit(200)),all(db.from("freeform_boards").select("id,name,owner_id,updated_at").order("updated_at",{ascending:false}).limit(200)),all(db.from("project_workspaces").select("id,name,kind,phase,owner_id,board_id,group_id,showroom_project_id").order("created_at",{ascending:false}).limit(200))]);
  const ids=[...new Set(direct.flatMap((z:any)=>[z.member_low_id,z.member_high_id]))],people=ids.length?await all(db.from("users").select("id,name").in("id",ids)):[];
  const names=new Map(people.map((z:any)=>[z.id,z.name]));
  return out({chats:[...direct.map((z:any)=>({kind:"direct",id:z.id,name:`${names.get(z.member_low_id)||"탈퇴 회원"} · ${names.get(z.member_high_id)||"탈퇴 회원"}`,createdAt:z.created_at})),...groups.map((z:any)=>({kind:"group",id:z.id,name:z.name,active:z.active,createdAt:z.created_at}))].sort((x:any,y:any)=>y.createdAt.localeCompare(x.createdAt)),boards,workspaces});
 }
 const monitorMatch=s.match(/^monitor\/(direct|group)\/(\d+)\/messages$/);
 if(monitorMatch&&method==="GET"){
  const kind=monitorMatch[1],chatId=Number(monitorMatch[2]),table=kind==="direct"?"direct_chats":"groups",messages=kind==="direct"?"direct_messages":"messages",column=kind==="direct"?"chat_id":"group_id";
  if(!await one(db.from(table).select("id").eq("id",chatId)))return bad("채팅방을 찾을 수 없습니다.",404);
  const rows=await all(db.from(messages).select("id,user_id,content,attachments,created_at,users(name)").eq(column,chatId).order("id",{ascending:false}).limit(200));
  const recent=await one(db.from("admin_chat_view_audit").select("id,viewed_at").eq("admin_id",a.id).eq("chat_kind",kind).eq("chat_id",chatId).order("viewed_at",{ascending:false}));
  if(!recent||Date.now()-new Date(recent.viewed_at).getTime()>60000)await save(db.from("admin_chat_view_audit").insert({admin_id:a.id,chat_kind:kind,chat_id:chatId}));
  return out({messages:await Promise.all(rows.reverse().map(async(z:any)=>({id:z.id,name:z.users?.name||"회원",content:z.content||"",createdAt:z.created_at,attachments:await signFiles(z.attachments||[],"chat-attachments")})))});
 }
 if(s==="chatbot"&&method==="GET"){
  const [faqs,questions,knowledge]=await Promise.all([all(db.from("showroom_chatbot_faqs").select("*").order("sort_order").order("id")),all(db.from("showroom_chatbot_questions").select("id,question,answer,status,created_at,answered_at,image_path,link_label,link_url").eq("status","pending").order("created_at",{ascending:false}).limit(200)),all(db.from("showroom_chatbot_knowledge").select("*").order("sort_order").order("id"))]);
  return out({faqs:await Promise.all(faqs.map(async(z:any)=>({id:z.id,question:z.question,answer:z.answer,sortOrder:z.sort_order,active:z.active,imagePath:z.image_path||"",...await chatbotRichOutput(z)}))),questions:await Promise.all(questions.map(async(z:any)=>({id:z.id,question:z.question,answer:z.answer,status:z.status,createdAt:z.created_at,answeredAt:z.answered_at,imagePath:z.image_path||"",...await chatbotRichOutput(z)}))),knowledge:await Promise.all(knowledge.map(async(z:any)=>({id:z.id,question:z.question,aliases:z.aliases||[],answer:z.answer,sortOrder:z.sort_order,active:z.active,imagePath:z.image_path||"",...await chatbotRichOutput(z)})))});
 }
 const knowledgePath=s.match(/^chatbot\/knowledge(?:\/(\d+))?$/);
 if(knowledgePath){const id=Number(knowledgePath[1]||0);
  if(method==="DELETE"&&id){const removed=await db.from("showroom_chatbot_knowledge").delete().eq("id",id).select("id");if(removed.error)throw removed.error;return removed.data?.length?out({message:"챗봇 지식을 삭제했습니다."}):bad("지식을 찾을 수 없습니다.",404)}
  if((method==="POST"&&!id)||(method==="PATCH"&&id)){
   const old=id?await one(db.from("showroom_chatbot_knowledge").select("*").eq("id",id)):null;if(id&&!old)return bad("지식을 찾을 수 없습니다.",404);
   const aliases=String(b.aliases??(old?.aliases||[]).join("\n")).split(/\r?\n/).map((v:string)=>v.trim()).filter(Boolean);
   if(aliases.length>12||aliases.some((v:string)=>v.length>180))return bad("비슷한 질문은 12개까지, 한 줄에 180자 이내로 입력해 주세요.");
   const row={question:text(b.question??old?.question,180,"대표 질문"),aliases,answer:text(b.answer??old?.answer,3000,"답변"),sort_order:Number.isInteger(Number(b.sortOrder))?Number(b.sortOrder):old?.sort_order??0,active:typeof b.active==="boolean"?b.active:old?.active??true,updated_at:new Date().toISOString(),...chatbotRichInput(b,old,a.id)};
   const saved=method==="POST"?await save(db.from("showroom_chatbot_knowledge").insert(row).select("id").single()):await save(db.from("showroom_chatbot_knowledge").update(row).eq("id",id).select("id").single());
   return out({id:saved.id,message:method==="POST"?"챗봇 지식을 등록했습니다.":"챗봇 지식을 수정했습니다."},method==="POST"?201:200);
  }
 }
 const faqPath=s.match(/^chatbot\/faqs(?:\/(\d+))?$/);
 if(faqPath){const id=Number(faqPath[1]||0);
  if(method==="DELETE"&&id){const removed=await db.from("showroom_chatbot_faqs").delete().eq("id",id).select("id");if(removed.error)throw removed.error;return removed.data?.length?out({message:"간편 질문을 삭제했습니다."}):bad("간편 질문을 찾을 수 없습니다.",404)}
  if((method==="POST"&&!id)||(method==="PATCH"&&id)){
   const old=id?await one(db.from("showroom_chatbot_faqs").select("*").eq("id",id)):null;if(id&&!old)return bad("간편 질문을 찾을 수 없습니다.",404);
   const row={question:text(b.question??old?.question,180,"간편 질문"),answer:text(b.answer??old?.answer,3000,"답변"),sort_order:Number.isInteger(Number(b.sortOrder))?Number(b.sortOrder):old?.sort_order??0,active:typeof b.active==="boolean"?b.active:old?.active??true,updated_at:new Date().toISOString(),...chatbotRichInput(b,old,a.id)};
   const saved=method==="POST"?await save(db.from("showroom_chatbot_faqs").insert(row).select("id").single()):await save(db.from("showroom_chatbot_faqs").update(row).eq("id",id).select("id").single());
   return out({id:saved.id,message:method==="POST"?"간편 질문을 추가했습니다.":"간편 질문을 수정했습니다."},method==="POST"?201:200);
  }
 }
 const questionPath=s.match(/^chatbot\/questions\/(\d+)$/);
 if(questionPath){const id=Number(questionPath[1]);if(method==="PATCH"){
  const old=await one(db.from("showroom_chatbot_questions").select("*").eq("id",id));if(!old)return bad("질문을 찾을 수 없습니다.",404);const answer=text(b.answer,3000,"답변");const saved=await db.from("showroom_chatbot_questions").update({answer,status:"answered",answered_at:new Date().toISOString(),...chatbotRichInput(b,old,a.id)}).eq("id",id).select("id");if(saved.error)throw saved.error;return saved.data?.length?out({message:"질문에 답변했습니다."}):bad("질문을 찾을 수 없습니다.",404)
 }if(method==="DELETE"){const removed=await db.from("showroom_chatbot_questions").delete().eq("id",id).select("id");if(removed.error)throw removed.error;return removed.data?.length?out({message:"질문을 삭제했습니다."}):bad("질문을 찾을 수 없습니다.",404)}}
 if(s==="projects"&&method==="GET"){
  const status=new URL(req.url).searchParams.get("status")||"pending";
  if(!["pending","approved","rejected"].includes(status))return bad("승인 상태를 확인해 주세요.");
  const rows=await all(db.from("showroom_projects").select("id,kind,name,description,instructions,web_url,image_path,model_path,project_phase,collaborator_ids,progress_entries,related_project_ids,status,rejection_reason,created_at,users!showroom_projects_owner_id_fkey(id,name,username)").eq("status",status).order("created_at",{ascending:false}).limit(200));
  const names=await collaboratorNames(rows);
  return out({projects:await Promise.all(rows.map(async(z:any)=>{const signed=await db.storage.from("project-images").createSignedUrl(z.image_path,3600);return{id:z.id,kind:z.kind,name:z.name,description:z.description,instructions:z.instructions,webUrl:z.web_url,imageUrl:signed.data?.signedUrl||"",...await projectModelOutput(z,true),status:z.status,rejectionReason:z.rejection_reason,author:z.users?.name||"삭제된 회원",username:z.users?.username||"",createdAt:z.created_at,...projectExtra(z,names)}}))});
 }
 const adminProject=s.match(/^projects\/(\d+)$/);
 if(adminProject&&method==="DELETE"){
  const id=Number(adminProject[1]),project=await one(db.from("showroom_projects").select("id,image_path,model_path,status").eq("id",id));
  if(!project)return bad("프로젝트를 찾을 수 없습니다.",404);
  const removed=await db.from("showroom_projects").delete().eq("id",id).select("id");
  if(removed.error)throw removed.error;if(!removed.data?.length)return bad("이미 변경된 프로젝트입니다.",409);
  const image=await db.storage.from("project-images").remove([project.image_path]);if(image.error)console.error("project image cleanup failed",image.error.message);await cleanProjectModel(project.model_path);
  return out({message:"게시된 프로젝트를 쇼룸에서 삭제했습니다."});
 }
 const projectDecision=s.match(/^projects\/(\d+)\/decision$/);
 if(projectDecision&&method==="POST"){
  const id=Number(projectDecision[1]),project=await one(db.from("showroom_projects").select("id,status").eq("id",id));
  if(!project)return bad("프로젝트 신청을 찾을 수 없습니다.",404);
  if(project.status!=="pending")return bad("승인 대기 중인 프로젝트만 처리할 수 있습니다.",409);
  if(!["approve","reject"].includes(b.action))return bad("승인 또는 반려를 선택해 주세요.");
  const approved=b.action==="approve";
  const changed=await db.from("showroom_projects").update({status:approved?"approved":"rejected",rejection_reason:approved?"":String(b.reason||"").trim().slice(0,300),reviewed_at:new Date().toISOString(),reviewed_by:a.id}).eq("id",id).eq("status","pending").select("id");
  if(changed.error)throw changed.error;if(!changed.data?.length)return bad("이미 처리된 프로젝트입니다.",409);
  return out({message:approved?"프로젝트를 쇼룸에 게시했습니다.":"프로젝트 신청을 반려했습니다."});
 }
 const competitionPath=s.match(/^competitions(?:\/(\d+))?$/);
 if(competitionPath){
  const id=Number(competitionPath[1]||0);
  if(method==="GET"&&!id){const rows=await all(db.from("showroom_competitions").select("*").order("year",{ascending:false}));return out({competitions:rows.map((z:any)=>({id:z.id,title:z.title,year:z.year,result:z.result,description:z.description,published:z.published,projectIds:z.project_ids||[]}))})}
  if(method==="DELETE"&&id){const removed=await db.from("showroom_competitions").delete().eq("id",id).select("id");if(removed.error)throw removed.error;if(!removed.data?.length)return bad("대회 이력을 찾을 수 없습니다.",404);return out({message:"대회 이력을 삭제했습니다."})}
  if((method==="POST"&&!id)||(method==="PATCH"&&id)){
   const old=id?await one(db.from("showroom_competitions").select("*").eq("id",id)):null;if(id&&!old)return bad("대회 이력을 찾을 수 없습니다.",404);
   const year=Number(b.year??old?.year);if(!Number.isInteger(year)||year<2000||year>2100)return bad("대회 연도를 확인해 주세요.");
   const projectIds=await approvedProjectIds(b.projectIds??old?.project_ids??[]);
   const row={title:text(b.title??old?.title,160,"대회 이름"),year,result:String(b.result??old?.result??"").trim().slice(0,160),description:String(b.description??old?.description??"").trim().slice(0,3000),published:typeof b.published==="boolean"?b.published:old?.published??true,project_ids:projectIds,updated_at:new Date().toISOString()};
   const saved=method==="POST"?await save(db.from("showroom_competitions").insert({...row,created_by:a.id}).select("id").single()):await save(db.from("showroom_competitions").update(row).eq("id",id).select("id").single());
   return out({id:saved.id,message:method==="POST"?"대회 이력을 등록했습니다.":"대회 이력을 수정했습니다."},method==="POST"?201:200);
  }
 }

 if(s==="overview"&&method==="GET"){let [u,n,e,g]=await Promise.all([all(db.from("users").select("status")),all(db.from("announcements").select("id")),all(db.from("events").select("id")),all(db.from("groups").select("id").eq("active",true))]);return out({pending:u.filter((v:any)=>v.status==="pending").length,approved:u.filter((v:any)=>v.status==="approved").length,rejected:u.filter((v:any)=>v.status==="rejected").length,announcements:n.length,events:e.length,groups:g.length})}if(s==="settings"&&method==="GET"){const settings=await one(db.from("site_settings").select("demo_enabled").eq("id",true));return out({username:a.username,mustChangePassword:a.must_change_password,httpsRequired:true,demoEnabled:!!settings?.demo_enabled})}if(s==="settings"&&method==="PATCH"){if(typeof b.demoEnabled!=="boolean")return bad("데모 모드 설정을 확인해 주세요.");const settings=await save(db.from("site_settings").update({demo_enabled:b.demoEnabled,updated_at:new Date().toISOString()}).eq("id",true).select("demo_enabled").single());return out({demoEnabled:settings.demo_enabled,message:settings.demo_enabled?"데모 모드를 켰습니다.":"데모 모드를 껐습니다."})}if(s==="notice-popups"&&method==="GET"){const [rows,announcements,polls,events]=await Promise.all([all(db.from("notice_popups").select("*").order("created_at",{ascending:false})),all(db.from("announcements").select("id,title").eq("published",true).order("created_at",{ascending:false})),all(db.from("polls").select("id,question").order("created_at",{ascending:false})),all(db.from("events").select("id,title,start_at").order("start_at"))]);return out({popups:rows.map((z:any)=>({id:z.id,title:z.title,content:z.content,linkType:z.link_type,linkUrl:z.link_url,targetId:z.target_id,active:z.active,createdAt:z.created_at})),targets:{announcements,polls,events}})}
 let pm=s.match(/^notice-popups(?:\/(\d+))?$/);if(pm){const id=Number(pm[1]||0);if(method==="DELETE"&&id){const removed=await db.from("notice_popups").delete().eq("id",id).select("id");if(removed.error)throw removed.error;if(!removed.data?.length)return bad("공지 팝업을 찾을 수 없습니다.",404);return out({message:"공지 팝업을 삭제했습니다."})}if(method==="POST"&&!id||method==="PATCH"&&id){const old=id?await one(db.from("notice_popups").select("*").eq("id",id)):null;if(id&&!old)return bad("공지 팝업을 찾을 수 없습니다.",404);const linkType=String(b.linkType??old?.link_type??"none"),linkUrl=String(b.linkUrl??old?.link_url??"").trim(),targetId=Number(b.targetId??old?.target_id??0);if(!["none","web","poll","announcement","event"].includes(linkType))return bad("연결 방식을 확인해 주세요.");if(linkType==="web"){try{const url=new URL(linkUrl);if(url.protocol!=="https:"||url.username||url.password)throw Error()}catch{return bad("웹 링크는 https:// 주소로 입력해 주세요.")}}if(["poll","announcement","event"].includes(linkType)){if(!Number.isSafeInteger(targetId)||targetId<1)return bad("연결할 항목을 선택해 주세요.");const table=linkType==="poll"?"polls":linkType==="event"?"events":"announcements";let lookup=db.from(table).select("id").eq("id",targetId);if(linkType==="announcement")lookup=lookup.eq("published",true);if(!await one(lookup))return bad("연결할 항목이 없거나 게시되지 않았습니다.",404)}const row={title:text(b.title??old?.title,160,"팝업 제목"),content:text(b.content??old?.content,5000,"팝업 내용"),link_type:linkType,link_url:linkType==="web"?linkUrl:null,target_id:["poll","announcement","event"].includes(linkType)?targetId:null,active:typeof b.active==="boolean"?b.active:old?.active??true,updated_at:new Date().toISOString()};const result=method==="POST"?await save(db.from("notice_popups").insert({...row,created_by:a.id}).select("id").single()):await save(db.from("notice_popups").update(row).eq("id",id).select("id").single());return out({id:result.id,message:method==="POST"?"공지 팝업을 만들었습니다.":"공지 팝업을 수정했습니다."},method==="POST"?201:200)}return bad("요청 방식을 확인해 주세요.",405)}
 if(s==="security"&&method==="GET")return out({username:a.username,mustChangePassword:a.must_change_password,httpsRequired:true});
 m=s.match(/^(applications|members)(?:\/(\d+)(?:\/(decision))?)?$/);if(m&&method==="GET"){let q=new URL(req.url).searchParams,base=db.from("users").select("id,username,name,age,school,grade,phone,status,is_officer,rejection_reason,created_at").eq("role","member").order("created_at",{ascending:false}),v=m[1]==="applications"?await all(base.eq("status",q.get("status")||"pending")):await all((q.get("q")?base.or("name.ilike.%"+q.get("q")+"%,username.ilike.%"+q.get("q")+"%,school.ilike.%"+q.get("q")+"%,phone.ilike.%"+q.get("q")+"%"):base).limit(300));return out({[m[1]]:v.map((z:any)=>({id:z.id,username:z.username,name:z.name,age:z.age,school:z.school,grade:z.grade,phone:z.phone,status:z.status,isOfficer:!!z.is_officer,rejectionReason:z.rejection_reason,createdAt:z.created_at}))})}
 if(m&&m[1]==="applications"&&m[2]&&m[3]==="decision"&&method==="POST"){let v=await one(db.from("users").select("*").eq("id",+m[2]).eq("status","pending"));if(!v)return bad("승인 대기 신청을 찾을 수 없습니다.",404);let ok=b.action==="approve";if(!ok&&b.action!=="reject")return bad("승인 또는 반려를 선택해 주세요.");await db.from("users").update({status:ok?"approved":"rejected",rejection_reason:ok?"":String(b.reason||"").slice(0,300)}).eq("id",v.id);if(ok)await db.auth.admin.updateUserById(v.auth_user_id,{email_confirm:true});return out({message:v.name+" 회원의 가입을 "+(ok?"승인":"반려")+"했습니다."})}
 if(m&&m[1]==="members"&&m[2]&&method==="DELETE"){
  const target=await one(db.from("users").select("id,auth_user_id").eq("id",Number(m[2])).eq("role","member"));
  if(!target)return bad("삭제할 회원을 찾을 수 없습니다.",404);
  const objects=new Map<string,Set<string>>();
  const addObject=(bucket:string,path:string)=>{if(!objects.has(bucket))objects.set(bucket,new Set());objects.get(bucket)!.add(path)};
  const collect=async(makeQuery:()=>any)=>{for(let page=0;;page++){const rows=await all(makeQuery().range(page*500,page*500+499));for(const row of rows)for(const attachment of row.attachments||[])if(typeof attachment?.path==="string")addObject("chat-attachments",attachment.path);if(rows.length<500)break}};
  await collect(()=>db.from("messages").select("attachments").eq("user_id",target.id));
  const directChats=await all(db.from("direct_chats").select("id").or("member_low_id.eq."+target.id+",member_high_id.eq."+target.id));
  for(let offset=0;offset<directChats.length;offset+=100){const ids=directChats.slice(offset,offset+100).map((chat:any)=>chat.id);await collect(()=>db.from("direct_messages").select("attachments").in("chat_id",ids))}
  if(target.auth_user_id){for(let page=0;;page++){const owned=await all(db.rpc("member_owned_storage_objects",{target_auth_user:target.auth_user_id}).range(page*500,page*500+499));for(const object of owned)addObject(object.bucket_id,object.object_name);if(owned.length<500)break}}
  for(const [bucket,names] of objects){const paths=[...names];for(let offset=0;offset<paths.length;offset+=100){const removed=await db.storage.from(bucket).remove(paths.slice(offset,offset+100));if(removed.error)throw removed.error}}
  if(target.auth_user_id){const removed=await db.auth.admin.deleteUser(target.auth_user_id);if(removed.error&&removed.error.status!==404)throw removed.error}
  const remaining=await one(db.from("users").select("id").eq("id",target.id));
  if(remaining){const deleted=await db.from("users").delete().eq("id",target.id);if(deleted.error)throw deleted.error}
  return out({message:"회원 계정과 관련 대화·응답을 삭제했습니다."})
 }
 if(m&&m[1]==="members"&&m[2]&&method==="PATCH"){const v=await one(db.from("users").select("*").eq("id",+m[2]).eq("role","member"));if(!v)return bad("회원을 찾을 수 없습니다.",404);const age=Number(b.age??v.age),phone=String(b.phone??v.phone),status=b.status??v.status,isOfficer=typeof b.isOfficer==="boolean"?b.isOfficer:!!v.is_officer;if(!Number.isInteger(age)||age<8||age>99)return bad("나이는 8~99 사이의 숫자로 입력해 주세요.");if(!/^01[016789]-?\d{3,4}-?\d{4}$/.test(phone))return bad("전화번호 형식을 확인해 주세요.");if(!["pending","approved","rejected"].includes(status))return bad("회원 상태를 확인해 주세요.");if(typeof b.isOfficer!=="undefined"&&typeof b.isOfficer!=="boolean")return bad("임원 상태를 확인해 주세요.");const memberUpdate=await db.from("users").update({name:text(b.name??v.name,40,"이름"),age,school:text(b.school??v.school,80,"학교"),grade:text(b.grade??v.grade,30,"학년"),phone,status,is_officer:status==="approved"&&isOfficer}).eq("id",v.id);if(memberUpdate.error)throw memberUpdate.error;if(status==="approved")await db.auth.admin.updateUserById(v.auth_user_id,{email_confirm:true});else await db.auth.admin.updateUserById(v.auth_user_id,{ban_duration:"876000h"});return out({message:"회원 정보를 저장했습니다."})}
if(s==="announcements"&&method==="GET"){let rows=await all(db.from("announcements").select("*").order("created_at",{ascending:false}));return out({announcements:await Promise.all(rows.map(async(z:any)=>({id:z.id,title:z.title,content:z.content,published:z.published,imagePaths:z.image_paths||[],images:await Promise.all((z.image_paths||[]).map(async(path:string)=>{const {data}=await db.storage.from("announcement-images").createSignedUrl(path,3600);return{path,url:data?.signedUrl||""}})),createdAt:z.created_at})))})}
 m=s.match(/^(announcements|events|polls|groups)(?:\/(\d+)(?:\/(members|responses))?)?$/);if(m){let k=m[1],id=+(m[2]||0),tail=m[3];if(m&&m[1]==="polls"&&m[2]&&m[3]==="responses"&&method==="GET"){const p0=await one(db.from("polls").select("*").eq("id",+m[2]));if(!p0)return bad("설문을 찾을 수 없습니다.",404);const vv=await all(db.from("poll_votes").select("option_index,responses_json,created_at,users(name)").eq("poll_id",+m[2]).order("created_at",{ascending:false}));if(isQuestionList(p0.options_json)){const questions=p0.options_json.map((q:any)=>{let values=vv.flatMap((v:any)=>{let a=v.responses_json?.[q.id];return Array.isArray(a)?a:a===undefined?[]:[a]});let labels=choiceTypes.has(q.type)?q.options:q.type==="linear_scale"?Array.from({length:q.scaleMax-q.scaleMin+1},(_,i)=>String(q.scaleMin+i)):[];return{...q,counts:labels.map((label:string,index:number)=>({label,index,count:values.filter((v:any)=>String(v)===label).length}))}});return out({questions,responses:vv.map((v:any)=>({name:v.users?.name,answers:v.responses_json||{},createdAt:v.created_at}))})}return out({counts:p0.options_json.map((label:string,index:number)=>({label,index,count:vv.filter((x:any)=>x.option_index===index).length})),responses:vv.map((x:any)=>({name:x.users?.name,optionIndex:x.option_index,option:p0.options_json[x.option_index],createdAt:x.created_at}))})}
if(k==="events"&&method==="GET"&&!id){let v=await all(db.from("events").select("*").order("start_at"));return out({events:v.map((z:any)=>({id:z.id,title:z.title,description:z.description,startAt:z.start_at,endAt:z.end_at}))})}if(k==="polls"&&method==="GET"&&!id)return out({polls:(await all(db.from("polls").select("*").order("created_at",{ascending:false}))).map((z:any)=>({id:z.id,question:z.question,description:z.description||"",options:isQuestionList(z.options_json)?[]:z.options_json,questions:isQuestionList(z.options_json)?z.options_json:null,closed:z.closed,createdAt:z.created_at}))});if(k==="groups"&&method==="GET"&&!id){let gs=await all(db.from("groups").select("*").order("updated_at",{ascending:false}));return out({groups:await Promise.all(gs.map(async(g:any)=>({id:g.id,name:g.name,description:g.description,active:g.active,members:(await all(db.from("group_members").select("users(id,name)").eq("group_id",g.id))).map((z:any)=>z.users)})))})}
 if(["announcements","events","polls"].includes(k)){if(method==="DELETE"&&id){const removed=await db.from(k).delete().eq("id",id).select("id");if(removed.error)throw removed.error;if(!removed.data?.length)return bad("항목을 찾을 수 없습니다.",404);return out({message:"삭제했습니다."})}let old=id?await one(db.from(k).select("*").eq("id",id)):null;if(id&&!old)return bad("항목을 찾을 수 없습니다.",404);let v:any={};if(k==="announcements"){let paths=b.imagePaths??old?.image_paths??[];if(!Array.isArray(paths)||paths.length>8||paths.some((path:string)=>typeof path!=="string"||!path.startsWith("announcements/"+a.id+"/")||path.includes("..")))return bad("공지사항 사진은 관리자 계정이 올린 이미지 8장까지 첨부할 수 있습니다.");v={title:text(b.title??old?.title,160,"제목"),content:text(b.content??old?.content,20000,"내용"),published:b.published??old?.published??true,image_paths:paths};}if(k==="events"){v={title:text(b.title??old?.title,120,"일정 제목"),description:String(b.description??old?.description??""),start_at:new Date(b.startAt??old?.start_at).toISOString(),end_at:new Date(b.endAt??old?.end_at).toISOString()};if(v.end_at<v.start_at)return bad("종료 시간은 시작 시간보다 늦어야 합니다.")}if(k==="polls"){if(b.questions!==undefined){v={question:text(b.question??old?.question,240,"설문 제목"),description:String(b.description??old?.description??"").trim().slice(0,3000),options_json:buildPollQuestions(b.questions),closed:b.closed??old?.closed??false}}else{let o=b.options??old?.options_json;if(b.options!==undefined&&(!Array.isArray(o)||o.length<2||o.length>10))return bad("선택 항목은 2~10개 입력해 주세요.");v={question:text(b.question??old?.question,240,"질문"),description:String(b.description??old?.description??"").trim().slice(0,3000),options_json:o??[],closed:b.closed??old?.closed??false}}}let r=method==="POST"?await save(db.from(k).insert({...v,created_by:a.id}).select("*").single()):await save(db.from(k).update(v).eq("id",id).select("*").single());return out({[k.slice(0,-1)]:r},method==="POST"?201:200)}
 if(k==="groups"&&method==="DELETE"&&id){const removed=await db.from("groups").delete().eq("id",id).select("id");if(removed.error)throw removed.error;if(!removed.data?.length)return bad("그룹을 찾을 수 없습니다.",404);return out({message:"그룹과 대화·일정·할 일을 완전히 삭제했습니다."})}
 if(k==="groups"&&method==="POST"){let ids=[...new Set((b.memberIds||[]).map(Number))],valid=ids.length?await all(db.from("users").select("id").in("id",ids).eq("role","member").eq("status","approved")):[];if(valid.length!==ids.length||ids.length>100)return bad("승인된 회원만 그룹에 배정할 수 있습니다.");let g=await save(db.from("groups").insert({name:text(b.name,100,"그룹 이름"),description:String(b.description||""),created_by:a.id}).select("*").single());if(ids.length){const assigned=await db.from("group_members").insert(ids.map((user_id:number)=>({group_id:g.id,user_id})));if(assigned.error){await db.from("groups").delete().eq("id",g.id);throw assigned.error}}return out({group:g},201)}
 if(k==="groups"&&id&&tail==="members"&&method==="PUT"){let ids=[...new Set((b.memberIds||[]).map(Number))],valid=ids.length?await all(db.from("users").select("id").in("id",ids).eq("role","member").eq("status","approved")):[];if(valid.length!==ids.length)return bad("승인된 회원만 그룹에 배정할 수 있습니다.");if(ids.length){const added=await db.from("group_members").upsert(ids.map((user_id:number)=>({group_id:id,user_id})),{onConflict:"group_id,user_id",ignoreDuplicates:true});if(added.error)throw added.error}const removed=await db.from("group_members").delete().eq("group_id",id).not("user_id","in","("+ids.join(",")+")");if(removed.error&&ids.length)throw removed.error;if(!ids.length){const cleared=await db.from("group_members").delete().eq("group_id",id);if(cleared.error)throw cleared.error}return out({message:"그룹 구성원을 저장했습니다."})}
 if(k==="groups"&&id&&method==="PATCH"){let g=await save(db.from("groups").update({name:b.name,description:b.description,active:b.active}).eq("id",id).select("*").single());return out({group:g})}
 }}
 return bad("요청 경로를 찾을 수 없습니다.",404)
 }catch(e){let x=e as any;console.error("kfc-api request failed",JSON.stringify({path:pth,method,code:x?.code,message:x?.message}));return bad(x?.message||"요청을 처리하지 못했습니다.",x?.status||500)}
});



