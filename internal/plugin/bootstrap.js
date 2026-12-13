// 可信引导程序只转发有界 RPC，Worker 的全部系统权限都被关闭。
const encoder = new TextEncoder();
const write = (message) => Deno.stdout.writeSync(encoder.encode(JSON.stringify(message) + "\n"));
const workerSource = `
Object.defineProperty(globalThis,'Worker',{value:undefined,writable:false,configurable:false});
const {AsyncLocalStorage}=await import('node:async_hooks');
const scope=new AsyncLocalStorage();
const pending=new Map(), cleanups=[], tasks=[];
let sequence=0, instance, registering=false, stopping=false;
const request=(method,args={})=>new Promise((resolve,reject)=>{
  const id=++sequence;
  pending.set(id,{resolve,reject});
  postMessage({type:'rpc',id,method,args,scope:scope.getStore()??''});
});
const onDispose=callback=>{
  if(stopping || typeof callback!=='function') throw new Error('清理回调无效');
  cleanups.push(callback);
};
const every=(interval,callback)=>{
  if(!registering || tasks.length>=4 || !Number.isInteger(interval) || interval<1000 || interval>86400000 || typeof callback!=='function') throw new Error('任务注册无效');
  const controller=new AbortController();
  const id=tasks.length;
  const stop=()=>{
    if(controller.signal.aborted) return;
    controller.abort();
    if(!registering && !stopping) postMessage({type:'stopTask',id});
  };
  tasks.push({interval,callback,signal:controller.signal,stop});
  return stop;
};
const sdk=Object.freeze({
 config:()=>request('config'),
 storage:Object.freeze({get:key=>request('storage.get',{key}),set:(key,value)=>request('storage.set',{key,value})}),
 call:(tool,args)=>request('business.call',{tool,args}),
 fetch:(url,credential,options={})=>request('network.fetch',{...options,url,credential}),
 model:messages=>request('models.call',{messages}),
 onDispose,every
});
async function dispose(){
  if(stopping) return;
  stopping=true;
  registering=false;
  let failed=false;
  for(const task of tasks) task.stop();
  try{if(instance?.dispose) await instance.dispose()}catch{failed=true}
  for(const cleanup of cleanups.reverse()){
    try{await cleanup()}catch{failed=true}
  }
  if(failed) throw new Error('清理失败');
}
onmessage=async({data})=>{
  if(data.type==='response'){
    const item=pending.get(data.id);
    if(item){pending.delete(data.id);data.error?item.reject(new Error(data.error)):item.resolve(data.value)}
    return;
  }
  if(stopping) return;
  try{
    if(data.type==='dispose'){
      await dispose();
      postMessage({type:'disposed'});
      return;
    }
    if(data.type==='task'){
      const task=tasks[data.id];
      if(!task.signal.aborted){
        try{await scope.run('',()=>task.callback(task.signal))}
        catch(error){if(!task.signal.aborted) throw error}
      }
      postMessage({type:'taskDone',id:data.id});
      return;
    }
    if(data.type==='invoke'){
      const value=await scope.run(data.scope,()=>instance.invoke(data.method,data.args));
      postMessage({type:'result',value:value??null});
      return;
    }
    if(data.type!=='start') return;
    const module=await import('data:text/javascript;base64,'+data.code);
    if(data.method==='__install'||data.method==='__upgrade'){
      const hook=module[data.method.slice(2)];
      if(typeof hook!=='function') throw new Error('缺少声明的回调');
      await hook(Object.freeze({onDispose}),Object.freeze(data.args));
      await dispose();
      postMessage({type:'result',value:null});
      return;
    }
    registering=data.persistent===true;
    instance=await module.activate(sdk);
    registering=false;
    postMessage({type:'ready',intervals:tasks.map(t=>t.signal.aborted?0:t.interval)});
    if(data.persistent) return;
    const result=await instance.invoke(data.method,data.args);
    await dispose();
    postMessage({type:'result',value:result??null});
  }catch{
    try{await dispose()}finally{postMessage({type:'error'})}
  }
};`;
let persistent=false, ready=false;
const worker = new Worker(URL.createObjectURL(new Blob([workerSource],{type:'text/javascript'})),{type:'module',deno:{permissions:'none'}});
const fail=()=>{write({type:'error'});worker.terminate();Deno.exit(1)};
const startup=setTimeout(fail,10000);
// 计时在 Worker 外，脚本死循环或主动停止后仍不返回，都不能撤销本轮超时。
const tasks=[];
function schedule(task,id){
  if(!task.interval) return;
  task.timer=setTimeout(()=>{
    task.deadline=setTimeout(fail,30000);
    worker.postMessage({type:'task',id});
  },task.interval);
}
worker.onmessage=({data})=>{
  if(data.type==='ready'){
    if(ready || !Array.isArray(data.intervals) || data.intervals.length>4) fail();
    ready=true;
    clearTimeout(startup);
    if(!persistent) return;
    for(const interval of data.intervals){
      if(interval!==0 && (!Number.isInteger(interval)||interval<1000||interval>86400000)) fail();
      const task={interval};
      tasks.push(task);
      schedule(task,tasks.length-1);
    }
    write({type:'ready',hasTasks:tasks.some(task=>task.interval>0)});
    return;
  }
  if(data.type==='stopTask'||data.type==='taskDone'){
    const task=tasks[data.id];
    if(!Number.isInteger(data.id)||!task) fail();
    if(data.type==='stopTask'){
      clearTimeout(task.timer);
      task.interval=0;
    }else{
      if(!task.deadline) fail();
      clearTimeout(task.deadline);
      task.deadline=undefined;
      schedule(task,data.id);
    }
    return;
  }
  write(data);
  if(data.type==='error'||data.type==='disposed'||(data.type==='result'&&!persistent)){
    worker.terminate();Deno.exit(data.type==='error'?1:0);
  }
};
worker.onerror=fail;
const decoder=new TextDecoder();
let buffer='';
try{
  for await(const chunk of Deno.stdin.readable){
    buffer+=decoder.decode(chunk,{stream:true});
    if(buffer.length>1048576) Deno.exit(1);
    let newline;
    while((newline=buffer.indexOf('\n'))>=0){
      const line=buffer.slice(0,newline);
      buffer=buffer.slice(newline+1);
      const message=JSON.parse(line);
      if(message.type==='start') persistent=message.persistent===true;
      worker.postMessage(message);
    }
  }
}finally{
  // 宿主异常退出后管道会关闭。即使还有周期任务，也不能让 Worker 在后台继续运行。
  worker.terminate();
  Deno.exit(1);
}
