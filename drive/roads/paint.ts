// Interpolate positions in the asphalt's local frame. Subtracting
// world coordinates per pixel costs centimetres on western islands.
export const crossingVertex = `
 stripes=crossPaint;
 stripes.xy-=blockOrigin;
 vec2 paintXZ=position.xz-blockOrigin;
`;

// Approximate dimensions of Japanese pavement markings. Distances in
// metres. Derivative filtering converges to average paint coverage instead
// of making thin paint wider with distance or flashing between on and off.
export const paintShader = `
float band(float d,float halfSize,float pixel) {
 float w=max(.001,pixel);
 return clamp((halfSize-abs(d))/w+.5,0.,1.)*min(1.,2.*halfSize/w);
}
// Integrate a smooth pixel footprint across both edges of a stroke.
// When a narrow stroke fits inside the pixel it still covers its full
// area. A second fade for subpixel width would count that loss twice.
float ink(float d,float halfSize,float pixel) {
 float p=max(.001,pixel);
 float w=p*mix(1.23,.68,smoothstep(.34,1.40,halfSize/p));
 return smoothstep(-w,w,d+halfSize)-smoothstep(-w,w,d-halfSize);
}
// The navigation chevrons occupy 4.7% of a 7 m period, even if a
// whole mark fits between two screen rows. Measure the slanted band
// in metres before wrapping it, including any sideways guide movement.
float chevron(float along,float offset,float overhead) {
 float dist=abs(offset);
 float s=along+1.155*dist-.1645;
 vec2 footprint=clamp(fwidth(vec2(offset,s)),vec2(.002),vec2(6.));
 float axis=ink(dist,mix(.39,1.1,overhead),footprint.x);
 float d=mod(s+3.5,7.)-3.5;
 float stripe=ink(d,.1645,min(2.6,footprint.y));
 return axis*mix(stripe,.047,smoothstep(2.1,4.5,footprint.y));
}
float tactileDots(vec2 pathUV,vec2 pixel) {
 // Keep the round relief up close. Where a pixel spans rows of
 // bumps, integrate per axis, preserving the visible columns.
 vec2 dotDelta=abs(fract(pathUV*15.)-.5);
 vec2 dotSpan=pixel*15.;
 float roundDot=1.-smoothstep(.08,.27,length(dotDelta));
 // The radial mask covers .101882 of a cell. Its equivalent square
 // has side .3192. Match variance with a smooth edge plus one pixel
 // (variance w*w/5 and span*span/12), staying inside the cell.
 vec2 w=min(vec2(.34),sqrt(.00675+(5./12.)*dotSpan*dotSpan));
 vec2 axis=smoothstep(-w,w,dotDelta+.1596)-smoothstep(-w,w,dotDelta-.1596);
 axis=mix(axis,vec2(.3192),smoothstep(vec2(.47),vec2(.97),dotSpan));
 return mix(roundDot,axis.x*axis.y,smoothstep(.12,.36,max(dotSpan.x,dotSpan.y)));
}
float bars(float s,float period,float halfSize,float pixel){
 float r=mod(s+.5*period,period)-.5*period;
 return mix(band(r,halfSize,pixel),2.*halfSize/period,smoothstep(.42,1.,pixel/period));
}
// Filter a half-period duty cycle symmetrically. A 4 m stroke reduced
// to only a few screen rows should not leap between white and bare road
// as the sampling grid changes. Keep the near ends crisp.
float dash(float s,float pixel){
 float x=abs(mod(s+4.,8.)-4.);
 float w=max(.001,pixel)*(1.+.8*smoothstep(.23,1.12,pixel));
 float stroke=clamp(.5+(2.-x)/w,0.,1.);
 return mix(stroke,.5,smoothstep(1.6,4.,pixel));
}
// A tagged lack of stripes takes precedence. Width alone does not imply
// a legal centre line. Avoid assigning restrictions or orange paint.
float lines(float x,float s,float edge,float n,float flow,float spec,float inset,vec2 pixel) {
 if(spec==1. || (spec==0.&&n<1.))return 0.;
 float count=n<1.?(abs(flow)>7.?1.:2.):n;
 float span=2.*edge/count, margin=edge-abs(x);
 float outer=edge>2.4||abs(flow)>7.?ink(margin-inset,.075,pixel.x):0.;
 if(count<2. || margin<.5 ||(edge<2.72&&spec<2.))return outer;
 if(mod(count,2.)==1. && flow==0.)return outer;
 float stripe=mod(x+edge+.5*span,span)-.5*span;
 return max(outer, ink(stripe,.065,pixel.x)*dash(s,pixel.y));
}
// Coordinates of a transverse crossing in the road's frame (not the
// walking route). The same inputs are used by both adjoining meshes.
vec3 crossingUV(vec4 axis,vec2 positionXZ){
 float radius=length(axis.zw);
 vec2 dir=axis.zw/max(.001,radius);
 vec2 point=(positionXZ-axis.xy)*69.;
 return vec3(dot(point,vec2(dir.y,-dir.x)),dot(point,dir),radius);
}
float crossBars(vec3 uv,vec2 pixel){
 float clip=1.-smoothstep(uv.z-.38,uv.z-.18,abs(uv.x));
 // Include the neighbouring bar before resolving to mean coverage.
 float d=abs(fract(uv.x+.5)-.5), p=min(.61,pixel.x);
 float stripe=ink(d,.235,p)+ink(1.-d,.235,p);
 return mix(stripe,.47,smoothstep(.45,.83,pixel.x))*ink(uv.y,1.6,pixel.y)*clip;
}
float stopLine(float along,float across,float edge,float n,vec4 mark,float zebra,float code,float approach,vec2 pixel) {
 float flow=mark.w;
 bool one=abs(flow)>7.;
 float split=n>1.&&flow>0.&&!one?edge*(1.-2.*flow/n):0.;
 float signDir=one?sign(flow):sign(across-split);
 float d=signDir>0.?mark.y:mark.x;
 float line=ink(along-d,.18,pixel.y);
 // The setback at an explicitly signal-controlled crossing is a visual
 // estimate. Do not put a stop line on every crossing or at lone lights.
 if(code==3. && signDir*approach>=0. && abs(d-mark.z)>7.)line=max(line,ink(zebra+signDir*3.18,.18,pixel.y));
 if(!one)line*=smoothstep(0.,.08+pixel.x,abs(across-split));
 return line;
}
`;
