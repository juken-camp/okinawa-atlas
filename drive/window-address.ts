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
    float frameDistance=-1.;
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
    }else if(panel<1.5 && layoutId<1.5 && role<4.5 && indexRC.y>=0.){
      // The office elevations have three openings per strip. Change the
      // contents without moving a riser, spandrel or air conditioner to
      // another column. RGB and the glazing mask share one atlas read.
      float core=mod(indexRC.x*113.+floor(seed*256.)*47.,256.);
      float level=mod(core+indexRC.y*83.,256.);
      float serial=mod(level*(2.*level+37.)+core*indexRC.y*9.,256.);
      float col=floor(3.*st.x);
      if(panel<.5){
        // Concrete. The only outside unit and its pipe occupy the left
        // part of the upper photograph. Keep its full run below the sill.
        float flip=step(128.,core);
        float high=step(169.,serial);
        vec2 sheet=vec2(.008+.484*mix(st.x,1.-st.x,flip),.008+.242*(innerY+high));
        vec2 xy=1024.*vec2(sheet.x,1.-sheet.y);
        float band=step(190.,xy.x)+step(340.,xy.x);
        float centre=99.+162.*band-3.*step(1.5,band);
        // The glass masks span [40,158), [205,317), [363,477).
        // Keep the seam in the narrow metal strip around the panes.
        // Never move the plaster above or below an opening, even in shadow.
        vec2 delta=xy-vec2(centre,903.5-253.*high);
        float radius=59.-3.*step(.5,band)+step(1.5,band);
        slopeX=.484*(1.-2.*flip);
        // Distance in source texels from the change of photograph, or
        // from the narrow mullion inside it. Unused in the skyline pass.
        float edge=max(abs(delta.x)-radius-1.75,abs(delta.y)-53.25);
        frameDistance=abs(edge);
        if(edge<0.){
          frameDistance=min(frameDistance,abs(delta.x));
          // Advance by one or two columns per storey. Every opening
          // gets a different source column from the one above it.
          float sweep=indexRC.y+floor((159.*indexRC.y+79.*core)/256.);
          float j=mod(sweep+band*(1.+mod(floor(core*.25),2.)),3.);
          // Across a shared vertical joint use opposite source rows.
          // The outside plaster, equipment and pipes retain their UVs.
          float rightLeaf=max(0.,(band-1.)*(1.-2.*flip));
          float joint=indexRC.x+rightLeaf;
          float side=floor((363.*joint+187.*floor(seed*256.)+indexRC.y*(173.+53.*joint))/256.);
          float sheetRow=mod(band==1.?serial:side+rightLeaf,2.);
          float scale=(59.-3.*step(.5,j)+step(1.5,j))/radius;
          vec2 aim=vec2(99.+162.*j-3.*step(1.5,j),903.5-253.*sheetRow);
          xy=aim+delta*vec2(scale,1.);
          slopeX*=scale;
        }
        coord=vec2(xy.x,1024.-xy.y)/1024.;
      }else{
        // Stone. Interleave outer bays from both floors. Allow a single
        // planter to occupy a different bay, or none at all.
        float pick=mod(floor(serial/4.)+col*(1.+2.*mod(serial,2.)),4.);
        float j=2.*mod(pick,2.);
        float high=step(2.,pick);
        if(serial<122. && mod(floor(serial/2.),3.)==col){
          j=1.;
          high=mod(serial,2.);
        }
        float sense=1.-2.*mod(floor(serial/16.)+col,2.);
        coord.x=(602.+168.5*j+152.*(fract(3.*st.x)-.5)*sense)/1024.;
        coord.y=.008+.242*(innerY+high);
        slopeX=3.*152.*sense/1024.;
      }
    }else{
      float mixID=fract(dot(indexRC,vec2(.618033,.41356))+seed*4.53+indexRC.x*indexRC.y*.173);
      float flip=step(.5,mixID);
      float upper=step(.46,fract(mixID*3.78+seed));
      coord=vec2(mod(panel,2.),floor(panel/2.))*.5+.008+
          .484*vec2(mix(st.x,1.-st.x,flip),.5*(innerY+upper));
      slopeX=.484*(1.-2.*flip);
    }
`;
