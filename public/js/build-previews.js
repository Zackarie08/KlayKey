import {builderMarkup} from './pages/builder-workspace.js';

// One renderer at a time, even when a saved-build action replaces the list.
let queue=Promise.resolve();
const cache=new Map();
export function renderBuildPreviews(main,builds){
 const cards=builds.map(build=>({build,image:main.querySelector(`[data-build-preview="${build.id}"]`),status:main.querySelector(`[data-build-preview-status="${build.id}"]`)}));
 const task=async()=>{
  let viewer,host;
  const show=(card,url)=>{if(!card.image?.isConnected)return;card.image.src=url;card.image.hidden=false;card.status.hidden=true;};
  try{
   for(const card of cards){
    if(!card.image?.isConnected)continue;
    const key=JSON.stringify(card.build.configuration);
    if(cache.has(key)){show(card,cache.get(key));continue;}
    try{
     if(!viewer){
      const {mountKeyboard}=await import('/keyboard-3d/viewer/app.js?v=6');
      if(!card.image.isConnected)continue;
      host=document.createElement('div');host.inert=true;host.setAttribute('aria-hidden','true');
      host.style.cssText='position:fixed;left:-10000px;top:0;width:960px;height:640px;overflow:hidden;pointer-events:none';
      host.innerHTML=builderMarkup();document.body.append(host);
      const viewport=host.querySelector('#viewport');viewport.style.cssText='width:800px;height:500px;min-height:500px;max-height:none';
      viewer=await mountKeyboard(host.querySelector('#keyboard-builder'),{initial:card.build.configuration,thumbnail:true});
     }
     const url=await viewer.capturePreview(card.build.configuration);
     if(!url.startsWith('data:image/'))throw Error('Empty image');
     cache.set(key,url);if(cache.size>40)cache.delete(cache.keys().next().value);
     show(card,url);
    }catch{
     // Never show a generic keyboard as if it were the customer's design.
     if(card.status?.isConnected)card.status.textContent='Preview unavailable · Open Edit build to view your design';
     viewer?.dispose();viewer=null;host?.remove();host=null;
    }
   }
  }finally{viewer?.dispose();host?.remove();}
 };
 queue=queue.then(task,task);return queue;
}
