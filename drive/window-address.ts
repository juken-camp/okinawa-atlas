// One address for the photographic RGB and its glazing/opaque channel,
// in direct views and reflected walls. The source has 3 doors on 2 floors
// per material. The side units have different margins on white and tile.
// Preserve the pair at x=166..221 px around the first shared condenser.
// No extra texture fetch, no screen-position hash or fractional drift.
//
// st spans a whole strip, including partial strips on short returns. Keep
// dFdx/dFdy on the original unwrapped wall. Differentiating atlas UVs at
// a boundary would blur an otherwise sharp window when the camera moves.
export const bayAddress = /* glsl */ `
    bool openBay=gallery && layoutId<1.5 && indexRC.y>.5;
    float innerY=openBay ? max(.365+.139*st.y,st.y) : st.y;
    float slopeX;
    vec2 coord;
    float household=-1.;
    if(panel>1.5 && layoutId<1.5 && role<4.5 && indexRC.y>=0.){
      bool tile=panel>2.5;
      float col=floor(3.*st.x);
      float rr=indexRC.y;
      float key=mod(indexRC.x*137.+rr*71.+floor(seed*256.)*23.,256.);
      // Odd linear part + even quadratic is a permutation mod 256.
      float series=mod(key*(2.*key+103.)+rr*indexRC.x*17.,256.);
      float orientation=step(128.,series);
      float place=mix(col,2.-col,orientation);
      float turn=mod(series,8.);
      float cell;
      float mirror=orientation;
      if(!tile && turn<2.){
        cell=place<1.5?place:2.+mod(floor(series/8.),3.);
      }else{
        // A whole leaf, plants, guard rail and material are never sliced.
        // Higher choices 3..5 sample the upper source floor (WebGL y up).
        float n=tile?6.:4.;
        float hop=tile && turn<4.?2.:1.;
        cell=6.-n+mod(floor(series/4.)+hop*place,n);
        mirror=mod(floor(series/8.)+place+turn,2.);
      }
      household=fract((series*73.+col*91.+rr*23.+.5)/256.);
      float pitch=tile?161.:153.;
      float centre=(tile?772.:262.5)+(mod(cell,3.)-1.)*pitch;
      float sense=1.-2.*mirror;
      coord.x=(centre+pitch*(fract(st.x*3.)-.5)*sense)/1024.;
      coord.y=.508+.242*(innerY+step(3.,cell));
      slopeX=3.*sense*pitch/1024.;
    }else{
      float mixID=fract(dot(indexRC,vec2(.618033,.41356))+seed*4.53+indexRC.x*indexRC.y*.173);
      float flip=step(.5,mixID);
      float upper=step(.46,fract(mixID*3.78+seed));
      coord=vec2(mod(panel,2.),floor(panel/2.))*.5+.008+
          .484*vec2(mix(st.x,1.-st.x,flip),.5*(innerY+upper));
      slopeX=.484*(1.-2.*flip);
    }
`;
