struct Frame {
 view:mat4x4f, light:mat4x4f,
 // eye.w is the active light count. size.w is pixels per cell, or zero outside HD.
 eye:vec4f, size:vec4f, lights:array<vec4f,4>
};
@group(0) @binding(0) var<uniform> scene: Frame;
@group(1) @binding(0) var terrain:texture_2d<f32>;
@group(1) @binding(1) var smp:sampler;
@group(1) @binding(2) var shadow:texture_depth_2d;
@group(1) @binding(3) var comparison:sampler_comparison;
struct Vertex{
 @location(0) p:vec3f, @location(1) n:vec3f, @location(2) color:vec3f, @location(3) mat:vec4f
}
struct Instance {
 @location(4) col0:vec4f, @location(5) col1:vec4f, @location(6) col2:vec4f,
 @location(7) col3:vec4f, @location(8) param:vec4f
}
fn model(obj:Instance)->mat4x4f {
 return mat4x4f(obj.col0,obj.col1,obj.col2,obj.col3);
}
struct Out{
 @builtin(position) clip:vec4f, @location(0) pos:vec3f, @location(1) normal:vec3f,
 @location(2) color:vec3f, @location(3) mat:vec4f, @location(4) state:vec4f, @location(5) local:vec3f
}
@vertex fn depth(v:Vertex,obj:Instance)->@builtin(position) vec4f{
 return scene.light * model(obj) * vec4f(v.p,1);
}
@vertex fn vs(v:Vertex,obj:Instance)->Out{
 let transform=model(obj);
 let p=transform*vec4f(v.p,1);
 var color=v.color;
 if(v.mat.w==1.0){
  if(obj.param.x==1.){color=vec3f(.91,.04,.019);}
  if(obj.param.x==0.){color=vec3f(.51,.45,.34);}
 }
 if(v.mat.w==2.0&&obj.param.x==1.){color=vec3f(1.,.37,.02);}
 return Out(scene.view*p,p.xyz,normalize((transform*vec4f(v.n,0)).xyz),color,v.mat,obj.param,v.p);
}
fn noise(point:vec3f)->f32{
 var p=fract(point*.1031);
 p+=dot(p,p.yzx+33.33);
 return fract((p.x+p.y)*p.z);
}

// The four bilinear side taps and corners soften stair steps along the
// light's texel grid. The normal bias still uses the original surface normal.
fn sunlight(uv:vec2f, depthRef:f32)->f32 {
 let center=textureSampleCompareLevel(shadow,comparison,uv,depthRef);
 if(scene.size.w==0.){return center;}
 let stepUV=1.32/vec2f(textureDimensions(shadow));
 var total=4.*center;
 for(var i=0;i<4;i++){
  let axis=array(vec2f(1,0),vec2f(-1,0),vec2f(0,1),vec2f(0,-1))[i];
  total+=2.*textureSampleCompareLevel(shadow,comparison,uv+axis*stepUV,depthRef);
  total+=textureSampleCompareLevel(shadow,comparison,uv+(axis+vec2f(-axis.y,axis.x))*stepUV,depthRef);
 }
 return total/16.;
}

fn fireLight(pos:vec3f,n:vec3f)->vec3f {
 var intensity=0.;
 for(var i=0;i<i32(scene.eye.w);i++){
  let lamp=scene.lights[i];
  let delta=vec3f(lamp.x,lamp.z*.24,lamp.y)-pos;
  let d2=max(.001,dot(delta,delta));
  let falloff=max(0.,1.-d2/(lamp.z*lamp.z));
  intensity+=lamp.w*falloff*falloff*(.21+max(0.,dot(n,delta)*inverseSqrt(d2)));
 }
 return vec3f(2.8,1.04,.16)*min(intensity,1.4);
}

@fragment fn fs(o:Out)->@location(0) vec4f{
 var n=normalize(o.normal);
 let hd=scene.size.w>0.;
 let close=smoothstep(18.,57.,scene.size.w);
 let sun=normalize(vec3f(-.6,1.,.48));
 let v=scene.eye.xyz;
 let h=normalize(sun+v);
 var albedo=o.color;
 let floorUV=o.pos.xz/scene.size.xy;
 let sand=textureSample(terrain,smp,floorUV).rgb;
 if(o.mat.w<-.5){
  albedo=pow(sand,vec3f(2.2));
  if (any(floorUV<vec2f(0.))||any(floorUV>vec2f(1.))){
   let dist=length(max(abs(floorUV-.5)-.5,vec2f(0.))*scene.size.xy);
   albedo=mix(o.color,vec3f(.035,.04,.056),smoothstep(0.,7.,dist));
  }else if(hd){
   // Warped, sun-facing wind ripples diminish on grey tarmac and paving.
   let p=o.pos.xz;
   let desert=smoothstep(.22,.48,sand.r-sand.b);
   let dune=valueNoise(p*.31);
   let phase=dot(p,vec2f(3.8,12.5))+6.3*valueNoise(p*.75)+9.*dune;
   let slope=(sin(phase)+.38*close*sin(2.*phase))*desert*smoothstep(.24,.76,dune);
   n=normalize(vec3f(.1*slope,1.,.39*slope));
   let grit=valueNoise(p*12.)*.34+valueNoise(p*33.)*.22;
   albedo*=1.+.26*(dune-.5)*desert+close*(grit-.28);
  }
 }else if(o.mat.x<.01){
  albedo*=.90+.15*noise(floor(o.pos*18.))+.06*noise(floor(o.pos*5.));
  if(o.mat.w>2.5){
   // The same local relief follows every face, including the removable walls.
   let uv=o.pos.xz+o.pos.y*vec2f(.51,.79);
   let grain=valueNoise(uv*1.3)*.66+valueNoise(uv*4.9)*.34;
   if(o.mat.w<3.5){ // Lichen on the sides and streaks of moss across the cap.
    albedo*=.68+.63*grain;
    albedo=mix(albedo,vec3f(.14,.245,.056),.61*smoothstep(.66,.84,grain));
   }else if(o.mat.w<4.5){ // Blue layers compressed under a snow crust.
    let seam=sin(11.*o.pos.y+5.*grain);
    albedo*=.9+.16*grain+.12*(1.-abs(n.y))*seam;
   }else if(o.mat.z>0.){ // Cooler islands break up the molten surface.
    let heat=smoothstep(.21,.69,grain);
    albedo*=mix(vec3f(.12,.032,.019),vec3f(1.,1.45,.58),heat);
   }else{ // Pitted basalt with an amber bounce near the foot of the column.
    albedo*=.55+.77*grain+.26*valueNoise(uv*11.);
    albedo+=vec3f(.32,.056,.009)*(1.-smoothstep(.52,1.97,o.pos.y))*grain;
   }
  }else if(hd && o.color.r>o.color.g){
   // Exposed sedimentary beds and recessed ledges on the rock faces.
   let fold=valueNoise(o.pos.xz*.43);
   let strata=o.pos.y*13.+3.1*fold+.25*(o.pos.x+o.pos.z);
   let face=1.-smoothstep(.62,.95,n.y);
   let band=sin(strata)+.47*close*sin(strata*3.3);
   albedo*=(.81+.19*smoothstep(0.,.75,o.pos.y))*(.88+.23*fold+face*.18*band);
   albedo+=vec3f(.065,.035,.017)*face*smoothstep(.68,1.2,band);
  }
 }else if(o.mat.x>.05){
  // Paint wear moves with each animated joint, including detached parts.
  let fleck=noise(floor(select(o.pos,o.local,hd)*49.));
  albedo*=.93+.11*fleck;
  if(fleck>.996){albedo=mix(albedo,vec3f(.46,.41,.36),.35);}
  if(hd){
   let q=o.local.xy+o.local.z*vec2f(.63,-.56);
   let scuff=valueNoise(q*vec2f(5.,57.));
   albedo*=1.+close*.25*(scuff-.5);
   let dust=(1.-smoothstep(.1,.9,o.pos.y))*(.055+.115*scuff);
   albedo=mix(albedo,vec3f(.52,.25,.095),dust);
  }
 }
 let lp=scene.light*vec4f(o.pos+normalize(o.normal)*.04,1);
 let uv=lp.xy*vec2f(.5,-.5)+.5;
 var shade=1.;
 if(scene.size.z>.5&&all(uv>vec2f(0.))&&all(uv<vec2f(1.))){
  shade=sunlight(uv,lp.z-.0006);
 }
 let ndl=max(dot(n,sun),0.);
 let sky=mix(vec3f(.33,.18,.14),vec3f(.48,.56,.71),n.y*.5+.5);
 var light=sky+vec3f(.97,.81,.57)*ndl*shade;
 if(hd){
  light*=mix(vec3f(.70,.8,.92),vec3f(1.06,1.03,.98),shade);
  light+=fireLight(o.pos,n);
 }
 let metal=o.mat.x;
 let rough=o.mat.y;
 let spec=mix(vec3f(.065),albedo,metal)*pow(max(dot(n,h),0.),mix(96.,6.,rough))*shade*(1.-rough)*4.;
 let rim=pow(1.-max(dot(n,v),0.),3.)*metal;
 var rgb=albedo*light*(1.-metal*.2)+spec+vec3f(.42,.59,.83)*rim;
 if(hd && metal>.1){
  // Lacquer and steel pick up the warm ground and a cool strip of sky.
  let r=reflect(-v,n);
  let horizon=smoothstep(-.1,.18,r.y);
  let environment=mix(vec3f(.46,.18,.07),vec3f(.22,.41,.77),horizon);
  rgb+=environment*(.1+rim)*metal*(1.-rough)*(.48+shade*.52);
 }
 rgb+=albedo*o.mat.z*1.6;
 if(o.state.z>1.){
  // Blackened wreckage loses its emissive lights and most of its team paint.
  let ash=noise(floor(o.pos*12.));
  rgb=(albedo*.12+vec3f(.021,.018,.016))*light*(.55+ash*.65)+spec*.33;
 }else if(o.state.z>0. && o.state.z<1. && o.mat.x>.01){
  // Continuous patches of soot spread over the painted panels and lamps.
  let uvAsh=o.pos.xz+vec2f(.38,.89)*o.pos.y;
  let grime=.64*valueNoise(uvAsh*.89)+.24*valueNoise(uvAsh*3.7)+.12*noise(floor(o.pos*17.));
  let burn=smoothstep(.75,1.12,grime+o.state.z*.68);
  let coal=(vec3f(.019,.014,.012)+albedo*.068)*light+spec*.19;
  rgb=mix(rgb*(1.-.35*o.state.z),coal,burn);
 }else{
  rgb=mix(rgb,rgb*vec3f(.4,.32,.28),o.state.z*noise(floor(o.pos*2.)));
 }
 rgb+=vec3f(1.,.45,.13)*o.state.y;
 rgb+=vec3f(.28,.09,.06)*o.state.w;
 return vec4f(pow(max(rgb,vec3f(.0)),vec3f(1./2.2)),1.);
}

struct Sprite {
 @builtin(position) clip:vec4f, @location(0) uv:vec2f, @location(1) state:vec4f
}
@vertex fn spriteVs(@builtin(vertex_index) i:u32,obj:Instance)->Sprite {
 let corners=array(vec2f(-1,-1),vec2f(1,-1),vec2f(1,1),vec2f(-1,-1),vec2f(1,1),vec2f(-1,1));
 let uv=corners[i];
 return Sprite(scene.view*model(obj)*vec4f(uv,0,1),uv,obj.param);
}

fn valueNoise(p:vec2f)->f32 {
 let i=floor(p);
 let f=smoothstep(vec2f(0),vec2f(1),fract(p));
 let a=mix(noise(vec3f(i,0)),noise(vec3f(i+vec2f(1,0),0)),f.x);
 let b=mix(noise(vec3f(i+vec2f(0,1),0)),noise(vec3f(i+vec2f(1,1),0)),f.x);
 return mix(a,b,f.y);
}

@fragment fn spriteFs(s:Sprite)->@location(0) vec4f {
 let uv=s.uv;
 let r=length(uv);
 let kind=s.state.x;
 let t=s.state.y;
 let seed=s.state.z;
 let opacity=s.state.w;
 if(kind==5.){ // Contact shadow
  let a=opacity*pow(max(0.,1.-dot(uv,uv)),2.);
  return vec4f(vec3f(.09,.05,.07)*a,a);
 }
 if(kind==6.){ // Paired wheel or tank tread impressions
  let tread=abs(abs(uv.x)-.67);
  let width=mix(.13,.24,seed);
  let mask=1.-smoothstep(width-.045,width,tread);
  let bars=.71+.29*cos(uv.y*6.283+abs(uv.x)*4.);
  let a=opacity*mask*bars;
  return vec4f(vec3f(.22,.12,.08)*a,a);
 }
 if(kind==4.){ // Additive flash
  return vec4f(vec3f(1.,.72,.32)*opacity*max(0.,1.-r)*max(0.,1.-r)*2.,0.);
 }
 if(kind==3.){ // Incandescent streak, travelling towards +X
  let heat=1.-smoothstep(.06,1.,r);
  let color=mix(vec3f(1.,.23,.015),vec3f(1.,.96,.61),heat*(1.-t));
  return vec4f(color*heat*(.9+uv.x*.6)*opacity*2.,0.);
 }
 let p=uv*3.7+vec2f(seed,seed*.37-select(0.,t*3.,kind==2.));
 let cloud=valueNoise(p)*.55+valueNoise(p*2.3)*.3+valueNoise(p*5.2)*.15;
 let d=r+(cloud-.5)*.46;
 if(kind==0.){ // Burnt soil
  let a=(1.-smoothstep(.23,.91,d))*(.97-cloud*.38)*opacity*(1.-smoothstep(.45,1.,t));
  return vec4f(vec3f(.115,.07,.053)*a,a);
 }
 if(kind==1.){ // Dust pushed out along the ground
  let edge=abs(r+(cloud-.5)*.15-.81);
  let a=(1.-smoothstep(0.,.17,edge))*opacity;
  return vec4f(vec3f(1.,.76,.43)*a,a*.64);
 }
 // A turbulent fireball cools into a softer plume, with a sunlit top edge.
 let heat=1.-smoothstep(.06,.41,t+.17*(cloud-.5));
 let core=heat*(1.32-d+.18*uv.y);
 let fire=mix(vec3f(.88,.12,.015),vec3f(1.,.63,.055),smoothstep(.15,.76,core));
 let hot=mix(fire,vec3f(1.,1.,.86),smoothstep(.68,1.1,core));
 let smoke=vec3f(.27,.25,.25)*(.33+cloud+uv.y*.33+t*.65);
 let a=(1.-smoothstep(.26+heat*.28,.91,d))*opacity;
 return vec4f(mix(smoke,hot,heat)*a,a);
}
