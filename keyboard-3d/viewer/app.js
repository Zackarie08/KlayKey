import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {normalize} from './configuration.js?v=4';
import {KeyAnimation,TypingController} from './key-animation.js?v=3';
import {TypingAudio} from './typing-audio.js';
import {ControlModule} from './control-module.js?v=3';
import {runInteractionChecks} from './interaction-checks.js?v=3';

export async function mountKeyboard(root,options={}){
const lifetime=new AbortController();const signal=lifetime.signal;
const $=id=>root.querySelector('#'+id);
const manifestURL=new URL('../exports/keyboard_manifest.json?v=3',import.meta.url);
const loader=new GLTFLoader();
let manifest,state,model,layoutInfo,materials=new Map(),ticket=0,lastReport;
let animation,typing,audio,hardware,lastFrame=performance.now();
const runtimeErrors=[];
const ZONE_COLORS=['#FF3B5C','#FF9F1C','#2EE6A6','#2D9CFF','#B44CFF'];
const rgbUniforms={uMode:{value:0},uTime:{value:0},uIntensity:{value:2},uZone:{value:ZONE_COLORS.map(c=>new THREE.Color(c))}};
function setupRgb(){
  const caseGroup=model.getObjectByName('GROUP_CASE');if(!caseGroup)return;
  model.updateMatrixWorld(true);
  const box=new THREE.Box3().setFromObject(caseGroup),span=Math.max(1e-6,box.max.x-box.min.x),p=new THREE.Vector3();
  const names=new Set(manifest.bindings.rgbMaterials);
  model.traverse(o=>{
    if(!o.isMesh||Array.isArray(o.material)||!names.has(o.material.name))return;
    const pos=o.geometry.attributes.position,zone=new Float32Array(pos.count);
    for(let i=0;i<pos.count;i++){p.fromBufferAttribute(pos,i).applyMatrix4(o.matrixWorld);zone[i]=Math.min(1,Math.max(0,(p.x-box.min.x)/span));}
    o.geometry.setAttribute('zoneT',new THREE.BufferAttribute(zone,1));
  });
  for(const name of names){
    const m=materials.get(name);if(!m||m.userData.klayRgb)continue;m.userData.klayRgb=true;
    m.onBeforeCompile=shader=>{
      shader.uniforms.uMode=rgbUniforms.uMode;shader.uniforms.uTime=rgbUniforms.uTime;
      shader.uniforms.uIntensity=rgbUniforms.uIntensity;shader.uniforms.uZone=rgbUniforms.uZone;
      shader.vertexShader='attribute float zoneT;\nvarying float vZoneT;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvZoneT=zoneT;');
      shader.fragmentShader='uniform float uMode;\nuniform float uTime;\nuniform float uIntensity;\nuniform vec3 uZone[5];\nvarying float vZoneT;\n'+shader.fragmentShader.replace('vec3 totalEmissiveRadiance = emissive;',`vec3 totalEmissiveRadiance = emissive;
if(uMode>0.5){
  vec3 zoneColor;
  if(uMode>1.5){
    vec3 k=clamp(abs(mod(fract(vZoneT-uTime*0.12)*6.0+vec3(0.0,4.0,2.0),6.0)-3.0)-1.0,0.0,1.0);
    zoneColor=pow(k,vec3(2.2));
  }else{
    zoneColor=uZone[int(min(4.0,floor(vZoneT*5.0)))];
  }
  totalEmissiveRadiance=zoneColor*uIntensity;
}`);
    };
    m.customProgramCacheKey=()=>'klay-rgb-v1';m.needsUpdate=true;
  }
}
window.addEventListener('error',e=>runtimeErrors.push(e.message),{signal});
window.addEventListener('unhandledrejection',e=>runtimeErrors.push(String(e.reason)),{signal});
const scene=new THREE.Scene();
const camera=new THREE.PerspectiveCamera(34,1,.005,8);
const renderer=new THREE.WebGLRenderer({antialias:true,alpha:true});
renderer.setPixelRatio(options.thumbnail?1:Math.min(devicePixelRatio,2));
renderer.outputColorSpace=THREE.SRGBColorSpace;
renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.1;
$('viewport').appendChild(renderer.domElement);
const pmrem=new THREE.PMREMGenerator(renderer);const room=new RoomEnvironment();
const environment=pmrem.fromScene(room,.04);scene.environment=environment.texture;
room.dispose();pmrem.dispose();scene.environmentIntensity=.7;
scene.add(new THREE.HemisphereLight(0xcdbce6,0x423646,1));
const key=new THREE.DirectionalLight(0xfff1e2,3);key.position.set(-.3,.6,.4);scene.add(key);
const fill=new THREE.DirectionalLight(0xa79cff,1.5);fill.position.set(.4,.3,-.4);scene.add(fill);
const controls=new OrbitControls(camera,renderer.domElement);
controls.enableDamping=true;controls.minDistance=.15;controls.maxDistance=1.5;
controls.maxPolarAngle=Math.PI*.9;controls.zoomToCursor=true;
controls.addEventListener('change',()=>controls.target.clamp(new THREE.Vector3(-.3,-.1,-.3),new THREE.Vector3(.3,.25,.3)));
const resize=()=>{const el=$('viewport');if(!el||!el.clientWidth||!el.clientHeight)return;renderer.setSize(el.clientWidth,el.clientHeight);camera.aspect=el.clientWidth/el.clientHeight;camera.updateProjectionMatrix();resetCamera();};
const observer=new ResizeObserver(resize);observer.observe($('viewport'));resize();
if(!options.thumbnail)renderer.setAnimationLoop(now=>{const dt=Math.min(.05,(now-lastFrame)/1000);lastFrame=now;rgbUniforms.uTime.value=now/1000;animation?.update(now);hardware?.update(dt);controls.update();renderer.render(scene,camera);});
function resetCamera(){
 if(!model)return;
 model.updateMatrixWorld(true);
 const box=new THREE.Box3().setFromObject(model.getObjectByName('GROUP_CASE'));
 if(manifest.compatibility.connectionVisibility[state.connection])box.expandByObject(model.getObjectByName('OPTION_CABLE'));
 const center=box.getCenter(new THREE.Vector3()),size=box.getSize(new THREE.Vector3());
 const direction=new THREE.Vector3(.35,.9,1).normalize();
 const right=new THREE.Vector3().crossVectors(new THREE.Vector3(0,1,0),direction).normalize();
 const up=new THREE.Vector3().crossVectors(direction,right).normalize();
 const tan=Math.tan(THREE.MathUtils.degToRad(camera.fov/2));let distance=0;
 for(const x of [-.5,.5])for(const y of [-.5,.5])for(const z of [-.5,.5]){
   const corner=new THREE.Vector3(x*size.x,y*size.y,z*size.z);
   distance=Math.max(distance,Math.abs(corner.dot(right))/(tan*camera.aspect)+corner.dot(direction),Math.abs(corner.dot(up))/tan+corner.dot(direction));
 }
 distance*=1.22;controls.target.copy(center);camera.position.copy(center).addScaledVector(direction,distance);
 controls.minDistance=distance*.65;controls.maxDistance=distance*2.5;controls.update();
}
$('reset-camera').addEventListener('click',resetCamera);
function dispose(root){const geometries=new Set(),mats=new Set(),textures=new Set();root.traverse(o=>{if(o.isMesh){geometries.add(o.geometry);(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>mats.add(m));}});geometries.forEach(g=>g.dispose());mats.forEach(m=>{for(const value of Object.values(m))if(value?.isTexture)textures.add(value);m.dispose();});textures.forEach(t=>{t.dispose();t.source?.data?.close?.();});}
function select(id,items){$(id).replaceChildren(...items.map(item=>new Option(item.name,item.id)));}
function visible(name,value){const obj=model.getObjectByName(name);if(obj)obj.visible=value;}
function syncControls(reasons=[]){
  for(const [id,value] of Object.entries(state)){const el=$(id);if(el){if(el.type==='checkbox')el.checked=value;else el.value=value;}}
  $('rgbColor').disabled=state.rgbMode!=='static';$('rgbColor').closest('label').hidden=state.rgbMode!=='static';
  if($('custom-keycap-colors')){const custom=state.keycapColorMode==='custom';$('custom-keycap-colors').hidden=!custom;if(custom)$('keycapTheme').value='custom';$('custom-color-base').textContent='Base set: '+manifest.keycapThemes.find(t=>t.id===state.keycapTheme).name+'. Colors change the finish; pricing and stock use this set.';for(const role of ['alpha','modifier','accent']){$('cap-'+role).value=state.customKeycapColors[role];const hex=$('cap-hex-'+role);hex.disabled=!custom;$('cap-'+role).disabled=!custom;if(document.activeElement!==hex){hex.value=state.customKeycapColors[role];hex.setCustomValidity('');}}}
  if($('custom-case-color')){const custom=state.caseColorMode==='custom';$('custom-case-color').hidden=!custom;if(custom)$('caseColor').value='custom';const picker=$('case-color-picker'),hex=$('case-color-hex');picker.disabled=hex.disabled=!custom;picker.value=state.customCaseColor;if(document.activeElement!==hex){hex.value=state.customCaseColor;hex.setCustomValidity('');}}
  // The visible sound switch also reflects hardware-knob muting.
  $('soundEnabled').checked=state.soundEnabled&&!state.muted;
  $('rgbIntensity').disabled=state.rgbMode==='off';
  $('compatibility').textContent=reasons.map(r=>r.message).join(' ')||
    (state.layout==='60'?'Compact 60% chassis no additional control bay.':'Compatible components. Choose a knob, mini display, or neither.');
  for(const field of ['keycapTheme','switch','controlModule'])for(const option of $(field).options){const p=options.components?.find(p=>p.option_field===field&&p.option_value===option.value);if(p)option.disabled=!p.compatibility.layouts.includes(state.layout)||!p.compatibility.connections.includes(state.connection);}
  const moduleSelect=$('controlModule');for(const option of moduleSelect.options){const unsupported=state.layout==='60'&&option.value!=='none';option.hidden=unsupported;const product=options.components?.find(p=>p.option_field==='controlModule'&&p.option_value===option.value);option.disabled=unsupported||!!product&&(!product.compatibility.layouts.includes(state.layout)||!product.compatibility.connections.includes(state.connection));}
  moduleSelect.closest('label').hidden=state.layout==='60';
  const sw=manifest.switches.find(s=>s.id===state.switch);$('switch-info').textContent=sw.description;
  const cap=manifest.keycapMaterials.find(c=>c.id===state.keycapMaterial);
  $('sound-profile').textContent=sw.name+' + '+cap.name;$('volume-value').textContent=Math.round(state.volume*100)+'%';
}
function apply(){
  if(!model)return;
  const byId=(items,id)=>items.find(i=>i.id===id);
  const c=byId(manifest.caseColors,state.caseColor),f=byId(manifest.caseFinishes,state.caseFinish);
  for(const name of manifest.bindings.caseMaterial){const m=materials.get(name);m.color.set(state.caseColorMode==='custom'?state.customCaseColor:c.color);m.metalness=c.metallic*f.metallicMultiplier;m.roughness=THREE.MathUtils.clamp(c.roughness+f.roughnessOffset,.12,.85);}
  const theme={...byId(manifest.keycapThemes,state.keycapTheme),...(state.keycapColorMode==='custom'?state.customKeycapColors:{})};
  const cap=byId(manifest.keycapMaterials,state.keycapMaterial);
  for(const role of ['alpha','modifier','accent','legend']){
    const m=materials.get('MAT_KEYCAP_'+role.toUpperCase());m.color.set(theme[role]);
    if(role==='legend'){m.emissive.set(theme.legend);m.emissiveIntensity=state.rgbMode==='off'?0:theme.legendEmission;}
    else {const changed=(m.transmission>0)!==(cap.transmission>0);m.roughness=cap.roughness;m.metalness=cap.metalness;m.transmission=cap.transmission;m.ior=cap.ior;m.thickness=.0013;m.normalScale.setScalar(cap.normalScale);if(changed)m.needsUpdate=true;}
  }
  const sw=byId(manifest.switches,state.switch);materials.get('MAT_SWITCH_STEM').color.set(sw.visualColor);
  const palette=['#A66AFF','#51CDFF','#EF6BB2'];
  manifest.bindings.rgbMaterials.forEach((name,i)=>{const m=materials.get(name);const color=state.rgbMode==='white'?'#ffffff':state.rgbMode==='multi'?palette[i]:state.rgbColor;m.color.set(color);m.emissive.set(color);m.emissiveIntensity=state.rgbIntensity;});
  rgbUniforms.uMode.value=state.rgbMode==='rainbow'?2:state.rgbMode==='multi'?1:0;
  rgbUniforms.uIntensity.value=state.rgbIntensity;
  visible('GROUP_RGB',state.rgbMode!=='off');visible('RGB_UNDERGLOW',state.underglow);
  visible(manifest.bindings.connectionNode,manifest.compatibility.connectionVisibility[state.connection]);
  visible(manifest.bindings.knobNode,state.accessory==='knob');visible(manifest.bindings.displayNode,state.accessory==='display');
  audio?.setState(state);
  model.userData.configuration={...state};
  syncControls();renderer.render(scene,camera);
  $('status').textContent=`${layoutInfo.keyCount} keys · ${renderer.info.render.triangles.toLocaleString()} triangles · ${renderer.info.render.calls} draw calls`;

}
async function loadLayout(id){
  const request=++ticket;const next=manifest.layouts.find(l=>l.id===id);
  $('loading').hidden=false;$('loading').textContent=`Loading ${next.name}…`;
  try{
    const gltf=await loader.loadAsync(new URL(next.glb+'?v='+manifest.schemaVersion,manifestURL).href);
    if(request!==ticket){dispose(gltf.scene);return;}
    if(model){typing?.bind(null);scene.remove(model);dispose(model);}
    model=gltf.scene;layoutInfo=next;materials=new Map();
    const replacements=new Map();
    model.traverse(o=>{if(o.isMesh){
      if(/^MAT_KEYCAP_(ALPHA|MODIFIER|ACCENT)$/.test(o.material.name)&&!o.material.isMeshPhysicalMaterial){
        const original=o.material;if(!replacements.has(original)){const physical=new THREE.MeshPhysicalMaterial();THREE.MeshStandardMaterial.prototype.copy.call(physical,original);physical.defines={STANDARD:'',PHYSICAL:''};physical.name=original.name;replacements.set(original,physical);}o.material=replacements.get(original);
      }
      const list=Array.isArray(o.material)?o.material:[o.material];list.forEach(m=>materials.set(m.name,m));o.frustumCulled=false;
    }});replacements.forEach((_,old)=>old.dispose());
    scene.add(model);setupRgb();animation=new KeyAnimation(model,manifest.typing);typing.bind(animation);hardware.bind(model);
    apply();resetCamera();$('loading').hidden=true;
    $('model-name').textContent=`${next.name} · ${next.dimensionsMM.width.toFixed(0)} mm`;
  }catch(error){if(request!==ticket)return;$('loading').hidden=false;$('loading').textContent=`Could not load ${next.name}. Please reload the page or try again later. ${error.message}`;throw error;}
}
async function configure(patch){
  if(patch.accessory!==undefined&&patch.controlModule===undefined)patch={...patch,controlModule:{none:'none',knob:'volume-knob',display:'mini-display'}[patch.accessory]||'none'};
  if(patch.keycapTheme!==undefined&&patch.keycapColorMode===undefined)patch={...patch,keycapColorMode:'preset'};
  const previousConnection=state?.connection;const previous=state?.layout;const result=normalize(manifest,{...state,...patch});state=result.state;
  if(previous!==state.layout||!model)await loadLayout(state.layout);else {apply();if(previousConnection!==state.connection)resetCamera();}
  syncControls(result.reasons);options.onChange?.({...state});if(result.reasons.length)options.onNotice?.(result.reasons.map(r=>r.message).join(' '));return result;
}
$('controls').addEventListener('submit',e=>e.preventDefault());
$('controls').addEventListener('input',async e=>{
 const el=e.target;if(!el.id)return;
 try{
  if(el.id==='case-color-picker'||el.id==='case-color-hex'){if(!/^#[\da-f]{6}$/i.test(el.value)){el.setCustomValidity('Enter a six-digit hex color, for example #145A43.');return;}el.setCustomValidity('');await configure({customCaseColor:el.value});return;}
  if(el.id==='caseColor'){await configure(el.value==='custom'?{caseColorMode:'custom',customCaseColor:manifest.caseColors.find(c=>c.id===state.caseColor).color}:{caseColor:el.value,caseColorMode:'preset'});return;}
  if(el.id==='soundEnabled'){await configure({soundEnabled:el.checked,muted:false});return;}
  if(el.dataset.capColor||el.dataset.capHex){const role=el.dataset.capColor||el.dataset.capHex;if(!/^#[\da-f]{6}$/i.test(el.value)){el.setCustomValidity('Enter a six-digit hex color, for example #A66AFF.');return;}el.setCustomValidity('');await configure({customKeycapColors:{...state.customKeycapColors,[role]:el.value}});return;}
  if(el.id==='keycapTheme'){await configure(el.value==='custom'?{keycapColorMode:'custom',customKeycapColors:Object.fromEntries(['alpha','modifier','accent'].map(role=>[role,manifest.keycapThemes.find(t=>t.id===state.keycapTheme)[role]]))}:{keycapTheme:el.value,keycapColorMode:'preset'});return;}
  await configure({[el.id]:el.type==='checkbox'?el.checked:el.value});
 }catch(error){$('status').textContent=error.message;}
});
$('start-typing').addEventListener('click',async()=>{try{if(typing.active)typing.stop();else await typing.start();}catch(e){$('typing-status').textContent='Audio could not start: '+e.message;}});
$('stop-typing')?.addEventListener('click',()=>typing.stop());

async function runTests(){
  const saved={...state};const checks=[];const metrics=[];
  const assert=(name,condition)=>{checks.push({name,passed:!!condition});if(!condition)throw new Error(name);};
  const sameColor=(m,value)=>m.color.getHexString()===new THREE.Color(value).getHexString();
  $('run-tests').disabled=true;$('controls').inert=true;
  try{
    for(const layout of manifest.layouts){
      await configure({layout:layout.id});
      assert(`${layout.id}: GLB loaded`,model.getObjectByName('KEYBOARD_ROOT')?.userData.layout===layout.id);
      for(const c of manifest.caseColors){await configure({caseColor:c.id});assert(`${layout.id}: case ${c.id}`,sameColor(materials.get('MAT_CASE_ACTIVE'),c.color));}
      for(const f of manifest.caseFinishes){await configure({caseFinish:f.id});const c=manifest.caseColors.find(c=>c.id===state.caseColor);assert(`${layout.id}: finish ${f.id}`,Math.abs(materials.get('MAT_CASE_ACTIVE').metalness-c.metallic*f.metallicMultiplier)<1e-6);}
      for(const t of manifest.keycapThemes){await configure({keycapTheme:t.id});assert(`${layout.id}: theme ${t.id}`,['alpha','modifier','accent','legend'].every(role=>sameColor(materials.get('MAT_KEYCAP_'+role.toUpperCase()),t[role])));}
      for(const s of manifest.switches){await configure({switch:s.id});assert(`${layout.id}: switch ${s.id}`,sameColor(materials.get('MAT_SWITCH_STEM'),s.visualColor));}
      for(const r of manifest.rgbModes){await configure({rgbMode:r.id});assert(`${layout.id}: RGB ${r.id}`,model.getObjectByName('GROUP_RGB').visible===(r.id!=='off'));}
      await configure({keycapColorMode:'custom',customKeycapColors:{alpha:'#123ABC',modifier:'#456DEF',accent:'#FEDCBA'}});
      for(const [role,color] of Object.entries(state.customKeycapColors))assert(`${layout.id}: custom ${role} color`,sameColor(materials.get('MAT_KEYCAP_'+role.toUpperCase()),color));
      await configure({keycapColorMode:'preset'});
      await configure({rgbMode:'static',rgbColor:'#18cd82',rgbIntensity:3.1,underglow:false});
      assert(`${layout.id}: RGB color/intensity`,materials.get('MAT_RGB_EMISSIVE').emissive.getHexString()==='18cd82'&&materials.get('MAT_RGB_EMISSIVE').emissiveIntensity===3.1);
      assert(`${layout.id}: underglow off`,!model.getObjectByName('RGB_UNDERGLOW').visible);
      await configure({underglow:true});assert(`${layout.id}: underglow on`,model.getObjectByName('RGB_UNDERGLOW').visible);
      for(const c of manifest.connectionTypes){await configure({connection:c.id});assert(`${layout.id}: connection ${c.id}`,model.getObjectByName('OPTION_CABLE').visible===['wired','tri-mode'].includes(c.id));}
      for(const a of manifest.controlModules.filter(a=>layout.id!=='60'||a.id==='none')){await configure({controlModule:a.id});assert(`${layout.id}: module ${a.id}`,state.controlModule===a.id);assert(`${layout.id}: ${a.id} visibility`,!!model.getObjectByName('OPTION_KNOB')?.visible===(a.id==='volume-knob')&&!!model.getObjectByName('OPTION_DISPLAY')?.visible===(a.id==='mini-display'));}
      for(const cap of manifest.keycapMaterials){await configure({keycapMaterial:cap.id});assert(`${layout.id}: physical material ${cap.id}`,materials.get('MAT_KEYCAP_ALPHA').roughness===cap.roughness&&materials.get('MAT_KEYCAP_ALPHA').transmission===cap.transmission);}
      await runInteractionChecks({assert,animation,typing,audio,hardware,canvas:renderer.domElement,configure,state:()=>state,layout:layout.id});
      await configure({...manifest.defaults,layout:layout.id});renderer.render(scene,camera);
      metrics.push({layout:layout.id,triangles:renderer.info.render.triangles,drawCalls:renderer.info.render.calls,materials:materials.size});
    }
    await configure({layout:'75',accessory:'display',caseColor:'green'});await configure({layout:'60'});
    assert('Compact layout removes incompatible control module',state.accessory==='none');
    assert('Layout transition preserves compatible case color',state.caseColor==='green');
    assert('Renderer has non-empty drawing buffer',renderer.domElement.width>0&&renderer.domElement.height>0);
    assert('No runtime/console errors',runtimeErrors.length===0);
  }catch(error){checks.push({name:error.message,passed:false});}
  finally{
    lastReport={timestamp:new Date().toISOString(),threeRevision:THREE.REVISION,audioUnlocked:audio.context?.state==='running',audioChecks:audio.context?.state==='running'?'executed':'skipped: click Start Typing Test first',checks,metrics,runtimeErrors:[...runtimeErrors],passed:checks.every(c=>c.passed)};
    try{const result=await fetch('/__qa/report',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(lastReport)});if(!result.ok)throw Error('Report endpoint unavailable');}
    catch{ /* Other static servers can still use the Save report download button. */ }
    $('test-results').textContent=`${checks.filter(c=>c.passed).length}/${checks.length} passed\n`+metrics.map(m=>`${m.layout}%: ${m.triangles} triangles / ${m.drawCalls} calls`).join('\n')+'\n'+checks.filter(c=>!c.passed).map(c=>c.name).join('\n');
    $('download-tests').disabled=false;$('run-tests').disabled=false;$('controls').inert=false;
    await configure(saved);
  }
  return lastReport;
}
$('run-tests')?.addEventListener('click',runTests);
$('download-tests')?.addEventListener('click',()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(lastReport,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='viewer-validation.json';a.click();URL.revokeObjectURL(url);});
try{
  const response=await fetch(manifestURL);if(!response.ok)throw new Error(`Manifest HTTP ${response.status}`);manifest=await response.json();
  audio=new TypingAudio(manifest.soundProfiles);
  typing=new TypingController(renderer.domElement,audio,()=>state,message=>{$('typing-status').textContent=message;$('start-typing').textContent=typing?.active?'Stop typing test':'Start typing test';$('start-typing').setAttribute('aria-pressed',String(!!typing?.active));},signal);
  hardware=new ControlModule(renderer.domElement,camera,controls,()=>model,()=>state,configure,signal);
  for(const [id,key] of Object.entries({layout:'layouts',caseColor:'caseColors',caseFinish:'caseFinishes',keycapTheme:'keycapThemes',keycapMaterial:'keycapMaterials',switch:'switches',rgbMode:'rgbModes',connection:'connectionTypes',controlModule:'controlModules'}))select(id,manifest[key]);
  if($('custom-case-color'))$('caseColor').add(new Option('Custom — choose your own color','custom'));
  if($('custom-keycap-colors'))$('keycapTheme').add(new Option('Custom — choose your own colors','custom'));
  await configure(options.initial||manifest.defaults);
  // Public integration API: configuration remains serializable; model assets stay modular.
  if($('run-tests')&&new URLSearchParams(location.search).has('test'))await runTests();
}catch(error){$('loading').hidden=false;$('loading').textContent='The 3D preview is unavailable. Please reload or enable WebGL in your browser.';options.onError?.(error);}
return {configure,runTests,async capturePreview(configuration){
  // Normalize against defaults, not the previous card's choices.
  await configure(normalize(manifest,configuration).state);
  if(!model)throw new Error('Keyboard preview unavailable.');
  resetCamera();rgbUniforms.uTime.value=0;renderer.render(scene,camera);
  // Read immediately after rendering; no persistent drawing buffer is needed.
  return renderer.domElement.toDataURL('image/webp',.9);
},getState:()=>({...state}),getReport:()=>lastReport,dispose(){ticket++;lifetime.abort();observer.disconnect();typing?.stop();audio?.context?.close();controls.dispose();renderer.setAnimationLoop(null);if(model)dispose(model);environment.dispose();renderer.dispose();if(options.thumbnail)renderer.forceContextLoss();renderer.domElement.remove();}};
}
