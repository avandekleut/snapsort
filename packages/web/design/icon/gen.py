import math, sys, json
def catmull(pts, n=60, alpha=0.5):
    # centripetal CR through pts, endpoints duplicated
    P=[pts[0]]+pts+[pts[-1]]
    out=[]
    for i in range(1,len(P)-2):
        p0,p1,p2,p3=P[i-1],P[i],P[i+1],P[i+2]
        def t(a,b): return max(math.dist(a,b),1e-6)**alpha
        t0=0;t1=t0+t(p0,p1);t2=t1+t(p1,p2);t3=t2+t(p2,p3)
        for k in range(n):
            tt=t1+(t2-t1)*k/n
            def L(a,b,ta,tb): return tuple((tb-tt)/(tb-ta)*a[j]+(tt-ta)/(tb-ta)*b[j] for j in range(2))
            A1=L(p0,p1,t0,t1);A2=L(p1,p2,t1,t2);A3=L(p2,p3,t2,t3)
            B1=L(A1,A2,t0,t2);B2=L(A2,A3,t1,t3)
            out.append(L(B1,B2,t1,t2))
    out.append(pts[-1]); return out
def resample(c,step=1.0):
    d=[0]
    for a,b in zip(c,c[1:]): d.append(d[-1]+math.dist(a,b))
    tot=d[-1]; res=[];j=0
    N=int(tot/step)
    for i in range(N+1):
        s=tot*i/N
        while j<len(d)-2 and d[j+1]<s: j+=1
        f=(s-d[j])/(d[j+1]-d[j])
        res.append((c[j][0]+f*(c[j+1][0]-c[j][0]),c[j][1]+f*(c[j+1][1]-c[j][1])))
    return res,tot
def lerp(a,b,t): return a+(b-a)*t
def oklch(L,C,h):
    a=C*math.cos(math.radians(h));b=C*math.sin(math.radians(h))
    l=(L+0.3963377774*a+0.2158037573*b)**3
    m=(L-0.1055613458*a-0.0638541728*b)**3
    s=(L-0.0894841775*a-1.2914855480*b)**3
    r=4.0767416621*l-3.3077115913*m+0.2309699292*s
    g=-1.2684380046*l+2.6097574011*m-0.3413193965*s
    bb=-0.0041960863*l-0.7034186147*m+1.7076147010*s
    def f(x):
        x=min(max(x,0),1); return 12.92*x if x<=0.0031308 else 1.055*x**(1/2.4)-0.055
    return '#%02x%02x%02x'%tuple(round(f(v)*255) for v in (r,g,bb))
def hexl(c1,c2,t):
    a=[int(c1[i:i+2],16) for i in (1,3,5)];b=[int(c2[i:i+2],16) for i in (1,3,5)]
    return '#%02x%02x%02x'%tuple(round(lerp(x,y,t)) for x,y in zip(a,b))

def build(name, pts, W=84, nseg=7, gap=7, head_len=105, head_w=1.9, palette=None, bg=None, size=512, round_r=0, kw_raw=False, tail_skew=0, tail_mode='sq'):
    c=pts if kw_raw else catmull(pts)
    c,tot=resample(c,1.0)
    # body length excludes head: arrowhead base sits at s=tot-?; body = [0, tot]; head extends beyond via tangent
    body=tot
    segL=body/nseg
    def at(s):
        i=min(max(int(round(s)),0),len(c)-1)  # step 1.0 ≈ index
        i=min(i,len(c)-2); i0=max(i-1,0); i1=min(i+1,len(c)-1)
        tx,ty=c[i1][0]-c[i0][0],c[i1][1]-c[i0][1]; n=math.hypot(tx,ty)
        tx/=n;ty/=n
        return c[i],(tx,ty)
    def strip(s0,s1,w=W):
        wf=w if callable(w) else (lambda s:w)
        L=[];R=[]
        s=s0
        while True:
            (x,y),(tx,ty)=at(min(s,s1))
            nx,ny=-ty,tx
            ww=wf(min(s,s1));L.append((x+nx*ww/2,y+ny*ww/2));R.append((x-nx*ww/2,y-ny*ww/2))
            if s>=s1: break
            s=min(s+2,s1)
        return L+R[::-1]
    cols=palette
    shapes=[]
    for k in range(nseg):
        s0=k*segL+(gap/2 if k>0 else 0)
        s1=(k+1)*segL-(gap/2 if k<nseg-1 else 0)
        if k==nseg-1: s1=(k+1)*segL+2  # overlap into head
        extra=[]
        if k==0 and tail_mode!='sq':
            (x0,y0),(tx,ty)=at(0); nx,ny=-ty,tx
            if tail_mode=='round': r=W/2; wend=W
            elif tail_mode=='soft': r=0.35*W; wend=W
            else: r=0.39*W; wend=W*0.78
            if tail_mode=='taper':
                wf0=lambda s: wend+(W-wend)*min(s/segL,1)
                poly=strip(s0+r,s1,wf0); rr=wf0(r)/2
                u0=r
                # semicircle of radius rr centred at s=r
                cx,cy=at(r)[0]; cols_=[]
                pts=[(cx+rr*(math.cos(a)*tx+math.sin(a)*nx),cy+rr*(math.cos(a)*ty+math.sin(a)*ny)) for a in [math.pi/2+math.pi*i/24 for i in range(25)]]
                extra=[(pts,cols[k])]
                poly=poly
            else:
                poly=strip(s0+r,s1)
                cx,cy=x0,y0
                P=lambda u,v:(cx+tx*u+nx*v,cy+ty*u+ny*v)
                pts=[]
                if tail_mode=='round':
                    for i in range(25):
                        a=math.pi/2+math.pi*i/24  # from left(v=+) around back to right
                        pts.append(P(r+r*math.cos(a),r*math.sin(a)*0+ (W/2)*math.sin(a)))
                else:
                    c1=(r,W/2-r);c2=(r,-W/2+r)
                    pts.append(P(r+2,W/2))
                    for i in range(13):
                        a=math.pi/2+(math.pi/2)*i/12; pts.append(P(c1[0]+r*math.cos(a),c1[1]+r*math.sin(a)))
                    for i in range(13):
                        a=math.pi+(math.pi/2)*i/12; pts.append(P(c2[0]+r*math.cos(a),c2[1]+r*math.sin(a)))
                    pts.append(P(r+2,-W/2))
                extra=[(pts,cols[k])]
        else:
            poly=strip(s0,s1)
        if k==0 and tail_skew:
            (x,y),(tx,ty)=at(0); m=len(poly)//2
            poly[0]=(poly[0][0]+tx*tail_skew,poly[0][1]+ty*tail_skew)
            poly[-1]=(poly[-1][0]-tx*tail_skew,poly[-1][1]-ty*tail_skew)
        shapes.append((poly,cols[k])); shapes.extend(extra)
    # arrowhead at end
    (x,y),(tx,ty)=at(len(c)-2); nx,ny=-ty,tx
    bx,by=x-tx*2,y-ty*2
    hw=W*head_w/2
    base1=(bx+nx*hw,by+ny*hw);base2=(bx-nx*hw,by-ny*hw);tip=(bx+tx*head_len,by+ty*head_len)
    shapes.append(([base1,tip,base2],cols[-1]))
    return shapes,(segL,tot)

def svg(shapes,size=512,bg=None,rad=0,scale=1.0,off=(0,0),pad=0):
    o=[f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" width="{size}" height="{size}">']
    if bg: o.append(f'<rect width="{size}" height="{size}" rx="{rad}" fill="{bg}"/>')
    o.append(f'<g transform="translate({off[0]:.2f} {off[1]:.2f}) scale({scale:.4f})" stroke-linejoin="round">')
    for poly,col in shapes:
        d='M'+' L'.join(f'{x:.1f},{y:.1f}' for x,y in poly)+'Z'
        o.append(f'<path d="{d}" fill="{col}" stroke="{col}" stroke-width="1.2"/>')
    o.append('</g></svg>'); return '\n'.join(o)
def fit(shapes,size=512,margin=0.1):
    xs=[x for p,_ in shapes for x,y in p];ys=[y for p,_ in shapes for x,y in p]
    w=max(xs)-min(xs);h=max(ys)-min(ys);s=size*(1-2*margin)/max(w,h)
    return s,((size-w*s)/2-min(xs)*s,(size-h*s)/2-min(ys)*s)

def turtle(ops,start=(0,0),th=0.0,step=0.5):
    x,y=start;th=math.radians(th);pts=[(x,y)]
    for op in ops:
        if op[0]=='L':
            n=int(op[1]/step)
            for _ in range(n):
                x+=math.cos(th)*step;y+=math.sin(th)*step;pts.append((x,y))
        else: # ('A',R,deg) +deg = clockwise on screen
            R,deg=op[1],op[2];n=max(int(abs(math.radians(deg))*R/step),1);dth=math.radians(deg)/n
            for _ in range(n):
                th2=th+dth/2
                x+=math.cos(th2)*R*abs(dth);y+=math.sin(th2)*R*abs(dth)
                th+=dth;pts.append((x,y))
    return pts
