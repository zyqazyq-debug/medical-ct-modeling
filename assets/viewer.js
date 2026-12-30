import * as T from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {RectAreaLightUniformsLib} from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import {STLExporter} from 'three/examples/jsm/exporters/STLExporter.js';
import {zipSync,strToU8,gunzipSync,unzlibSync} from 'fflate';
const $=s=>document.getElementById(s),el=(tag,parent,txt)=>{const a=document.createElement(tag);if(txt)a.textContent=txt;parent.append(a);return a};
const unpack=s=>{const a=atob(s),b=new Uint8Array(a.length);for(let i=0;i<a.length;i++)b[i]=a.charCodeAt(i);return b};
const data=JSON.parse($('pack').textContent);$('pack').remove();
const rows=data.rows, v3=(x,y,z)=>new T.Vector3(x,z,-y);
const views=data.views;
let renderer,scene,camera,controls,group,plane,vi=0,tab='model',req=0,ao,soft,renderCount=0;
const addButton=(parent,name,fn)=>{const b=el('button',parent,name);b.type='button';b.onclick=fn;return b};
const chips=[];
function materialHook(s){
 s.vertexShader='attribute vec4 areaShade;attribute float cavity;varying vec4 vBlock;varying float vAO;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvBlock=areaShade;vAO=cavity;');
 const light=T.ShaderChunk.lights_fragment_begin.replace('rectAreaLight = rectAreaLights[ i ];','rectAreaLight = rectAreaLights[ i ];\nrectAreaLight.color *= 1.0 - 0.94 * min(1.0,vBlock[i]);');
 s.fragmentShader='varying vec4 vBlock;varying float vAO;\n'+s.fragmentShader.replace('#include <lights_fragment_begin>',light).replace('#include <lights_fragment_end>','#include <lights_fragment_end>\nreflectedLight.indirectDiffuse *= 1.0 - .82 * min(1.0,vAO);');
}
function download(bytes,name,type){
 const a=document.createElement('a');
 const url=URL.createObjectURL(new Blob([bytes],{type}));
 a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),60000);
}
function exportParts(){
 const files={},manifest=[],exporter=new STLExporter();
 for(const row of rows.filter(r=>r.show)){
  const mesh=new T.Mesh(row.geo,row.mesh.material);
  mesh.rotation.x=Math.PI/2;mesh.updateMatrixWorld(true);
  const binary=exporter.parse(mesh,{binary:true});
  const name=String(row.id).padStart(2,'0')+'.stl';
  files[name]=new Uint8Array(binary.buffer,binary.byteOffset,binary.byteLength);
  manifest.push(name+'  '+row.name);
 }
 if(!manifest.length)return;
 files['parts.txt']=strToU8('STL LPS mm\n'+manifest.join('\n'));
 download(zipSync(files,{level:1}),'visible-stl.zip','application/zip');
}
function shading(){
 $('exportStl').disabled=!rows.some(r=>r.show);
 const n=rows.reduce((s,r)=>s+r.vertices,0),on=rows.filter(r=>r.show).map(r=>(r.id-1)*n);
 for(const r of rows){
  r.mesh.visible=r.show;if(!r.show)continue;
  const a=r.geo.attributes.cavity,b=r.geo.attributes.areaShade; a.array.fill(0);b.array.fill(0);
  for(const k of [0]){
   const start=k+r.start;
   for(let i=0;i<r.vertices;i++)a.array[i]=Math.min(255,a.array[i]+ao[start+i]);
   for(let i=0;i<r.vertices*4;i++)b.array[i]=Math.min(255,b.array[i]+soft[start*4+i]);
  }
  a.needsUpdate=b.needsUpdate=true;
 }
 $('visible').textContent=rows.filter(r=>r.show).length+' / '+rows.length+' 组';
 schedule();
}
function setup(){
 renderer=new T.WebGLRenderer({canvas:$('gl'),alpha:false,antialias:true,powerPreference:'high-performance'});
 renderer.setClearColor(0x0b1825);renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.AgXToneMapping;renderer.toneMappingExposure=.90;
 renderer.debug.onShaderError=()=>{$('status').textContent='图形着色器未能启动，可打开同目录的渲染图查看。';$('status').hidden=false};
 scene=new T.Scene(); group=new T.Group();scene.add(group);
 camera=new T.OrthographicCamera(-1,1,1,-1,.1,6500);
 controls=new OrbitControls(camera,$('gl'));controls.enableDamping=false;controls.minZoom=.1;controls.maxZoom=35;controls.addEventListener('change',schedule);
 const b=gunzipSync(unpack(data.mesh)),dv=new DataView(b.buffer,b.byteOffset,b.length),jlen=dv.getUint32(12,true),model=JSON.parse(new TextDecoder().decode(b.subarray(20,20+jlen))),offset=b.byteOffset+28+jlen;
 const view=i=>{const a=model.accessors[i],v=model.bufferViews[a.bufferView],C=a.componentType===5125?Uint32Array:a.componentType===5123?Uint16Array:Float32Array;return new C(b.buffer,offset+(v.byteOffset||0),a.count*(a.type==='VEC3'?3:1))};
 $('exportGlb').onclick=()=>download(b,'model.glb','model/gltf-binary');
 $('exportStl').onclick=exportParts;
 let start=0;
 for(let i=0;i<rows.length;i++){
  const r=rows[i],m=model.meshes[i].primitives[0],p=view(m.attributes.POSITION).slice();
  for(let k=0;k<p.length;k++)p[k]*=1000;
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.BufferAttribute(p,3));geo.setIndex(new T.BufferAttribute(view(m.indices),1));if(m.attributes.NORMAL!==undefined)geo.setAttribute('normal',new T.BufferAttribute(view(m.attributes.NORMAL),3));else geo.computeVertexNormals();
  geo.setAttribute('areaShade',new T.BufferAttribute(new Uint8Array(r.vertices*4),4,true));geo.setAttribute('cavity',new T.BufferAttribute(new Uint8Array(r.vertices),1,true));
  const mat=new T.MeshPhysicalMaterial({color:r.color,roughness:.48,metalness:0,specularIntensity:.54});
  mat.onBeforeCompile=materialHook;
  r.mesh=new T.Mesh(geo,mat);r.mesh.name=r.name;r.mesh.userData.row=r;r.geo=geo;r.start=start;r.show=true;start+=r.vertices;group.add(r.mesh);
 }
 ao=gunzipSync(unpack(data.ambient));soft=gunzipSync(unpack(data.lamps));delete data.mesh;delete data.ambient;delete data.lamps;
 if(ao.length!==start||soft.length!==4*start)throw Error('shade-data');
 RectAreaLightUniformsLib.init();scene.add(new T.AmbientLight(new T.Color(.86,.93,1),.65));
 const target=v3(...views[0][1]);
 for(const [d,p,sz,c]of [[[-210,-162,228],1260000,158,[1,.948,.88]],[[210,-130,10],360000,218,[.79,.89,1]],[[80,159,165],1040000,138,[.75,.86,1]],[[-70,-35,-245],185000,175,[1,.93,.83]]]){
  const size=sz*2.4*Math.sqrt(Math.PI)/2,l=new T.RectAreaLight(new T.Color(...c),p*5.76/(Math.PI*size*size),size,size);
  l.position.copy(target).add(v3(...d).multiplyScalar(2.4));l.lookAt(target);scene.add(l);
 }
 plane=new T.Group();const shape=new T.PlaneGeometry(...data.size);
 plane.add(new T.Mesh(shape,new T.MeshBasicMaterial({color:0x7ce6db,transparent:true,opacity:.07,side:T.DoubleSide,depthWrite:false})),new T.LineSegments(new T.EdgesGeometry(shape),new T.LineBasicMaterial({color:0x7ce6db,transparent:true,opacity:.7,depthWrite:false})));
 plane.rotation.x=-Math.PI/2;plane.position.set(...data.plane);scene.add(plane);plane.visible=false;
 new ResizeObserver(resize).observe($('viewport'));
 $('gl').addEventListener('webglcontextlost',e=>{e.preventDefault();$('status').hidden=false;$('status').textContent='图形上下文已中断，请重新打开此页。'});
 $('gl').addEventListener('dblclick',e=>{
  const rect=$('gl').getBoundingClientRect(),p=new T.Vector2((e.clientX-rect.left)/rect.width*2-1,-(e.clientY-rect.top)/rect.height*2+1),ray=new T.Raycaster();ray.setFromCamera(p,camera);
  const hit=ray.intersectObjects(rows.filter(r=>r.show).map(r=>r.mesh),false)[0];if(!hit)return;
  const chosen=hit.object.userData.row;for(const r of rows)r.show=r===chosen;syncRows();shading();$('hint').textContent=chosen.name+' · 点「显示全部」恢复';
 });
 shading();align();
 window.__caseStatus={parts:rows.length,faces:rows.reduce((a,r)=>a+r.faces,0),unit:'mm',get rendered(){return renderCount},get visible(){return rows.filter(r=>r.show).map(r=>r.id)},get ct(){return data.indices[+$('slice').value]}};
}
function schedule(){if(!req)req=requestAnimationFrame(()=>{req=0;if(renderer){renderer.render(scene,camera);renderCount++}})}
function resize(){
 if(!renderer)return;const w=$('viewport').clientWidth,h=$('viewport').clientHeight,ar=w/h;
 renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.7));renderer.setSize(w,h,false);
 const span=views[vi][3],height=Math.max(span,span*.46/ar);camera.left=-height*ar/2;camera.right=-camera.left;camera.top=height/2;camera.bottom=-camera.top;camera.updateProjectionMatrix();schedule();
}
function align(){
 if(!camera)return;const [name,c,d]=views[vi],center=v3(...c);camera.zoom=1;camera.position.copy(center).addScaledVector(v3(...d).normalize(),2400);camera.up.set(0,1,0);controls.target.copy(center);camera.lookAt(center);controls.update();chips.forEach((b,i)=>b.classList.toggle('on',i===vi));resize();
}
function syncRows(){for(const r of rows)if(r.check)r.check.checked=r.show}
function select(kind){
 for(const r of rows)r.show=kind==='all'||r.group===kind;
 syncRows();shading();
}
function drawCT(){
 const k=+$('slice').value,index=data.indices[k],w=data.w,h=data.h;
 const gray=unzlibSync(unpack(data.slices[k])),mask=$('overlay').checked?unzlibSync(unpack(data.masks[k])):null;
 const c=$('ct'),ctx=c.getContext('2d'),image=ctx.createImageData(w,h),colors={};
 for(const r of rows)colors[r.id]=new T.Color(r.color).convertLinearToSRGB().toArray().map(v=>v*255);
 for(let i=0;i<w*h;i++){
  const col=mask&&colors[mask[i]];
  for(let j=0;j<3;j++)image.data[4*i+j]=col?gray[i]*.66+col[j]*.34:gray[i];
  image.data[4*i+3]=255;
 }
 ctx.putImageData(image,0,0);
 $('layer').textContent='轴位 '+(index+1)+' / '+data.indices.length;
 $('zpos').textContent='LPS z '+(data.z+index*data.dz).toFixed(2)+' mm';
 if(plane){plane.position.y=data.z+index*data.dz;plane.visible=tab==='ct'&&$('planeToggle').checked;schedule()}
}
for(const [i,v]of views.entries())chips.push(addButton($('views'),v[0],()=>{vi=i;if(v[4])select(v[4]);else select('all');align()}));
for(const id of ['model','ct','info'])addButton($('tabs'),{model:'分件',ct:'切片',info:'说明'}[id],()=>{
 tab=id;for(const t of ['model','ct','info'])$(t+'Panel').hidden=t!==id;
 Array.from($('tabs').children).forEach((b,i)=>b.classList.toggle('on',['model','ct','info'][i]===id));
 if(plane)plane.visible=id==='ct'&&$('planeToggle').checked;if(id==='ct')drawCT();schedule();
});
$('tabs').firstChild.classList.add('on');
for(const [key,name]of [['all','显示全部']])addButton($('groups'),name,()=>select(key));
for(const g of ['axial']){
 el('h3',$('bones'),{axial:'分件列表',right:'',left:''}[g]);
 for(const r of rows.filter(r=>r.group===g)){
  const label=el('label',$('bones'));label.className='bone';const c=el('input',label);c.type='checkbox';c.checked=true;r.check=c;
  const swatch=el('i',label);swatch.style.background=r.color;el('span',label,r.name);
  c.onchange=()=>{r.show=c.checked;shading()};
 }
}
$('slice').max=data.indices.length-1;$('slice').value=data.indices.findIndex(x=>x>=data.indices.length/2-0.5);
$('slice').oninput=drawCT;$('overlay').onchange=drawCT;$('planeToggle').onchange=drawCT;
$('rough').oninput=()=>{for(const r of rows)r.mesh.material.roughness=+$('rough').value/100;schedule()};
$('reset').onclick=()=>{select('all');vi=0;align();$('hint').textContent='拖动旋转 · 滚轮缩放 · 右键平移 · 双击骨面单独查看'};
$('white').onchange=()=>{for(const r of rows)r.mesh.material.color.set($('white').checked?'#dfd5bf':r.color);schedule()};
try{setup();drawCT();$('status').hidden=true}catch(e){$('status').textContent='三维显示未启动。请检查 WebGL 支持，或导入 GLB / STL。';window.__caseError=String(e);console.error(e)}
