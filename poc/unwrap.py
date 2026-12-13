import sys, numpy as np, trimesh
from PIL import Image
D=sys.argv[1]; out=sys.argv[2]
m=trimesh.load(D+'/textured.obj',force='mesh',process=False)
tex=np.asarray(Image.open(D+'/textured_0_EgBcmwir.jpg').convert('RGB'))
TH,TW=tex.shape[:2]
V=m.vertices; F=m.faces; UV=m.visual.uv
C=V[F].mean(1); keep=C[:,1]>-0.45
# split branches above fork via PCA on xz
up=C[:,1]>-0.05
xz=C[keep&up][:,[0,2]]; mu=xz.mean(0); _,_,vt=np.linalg.svd(xz-mu); d=vt[0]
side=((C[:,[0,2]]-mu)@d)>0
res=[]
for name,sel in [('A',keep&up&side),('B',keep&up&~side)]:
    idx=np.where(sel)[0]; P=V[np.unique(F[idx])]
    c=P.mean(0); ev,evec=np.linalg.eigh(np.cov((P-c).T)); a0=evec[:,-1]; ax=a0*np.sign(a0[1])
    e1=np.cross(ax,[1,0,0]); e1/=np.linalg.norm(e1); e2=np.cross(ax,e1)
    rel=V-c; h=rel@ax; th=np.arctan2(rel@e2,rel@e1); r=np.hypot(rel@e1,rel@e2)
    R=np.median(r[np.unique(F[idx])]); circ=2*np.pi*R
    hmin,hmax=h[np.unique(F[idx])].min(),h[np.unique(F[idx])].max()
    PXCM=28; Wp=int(circ*100*PXCM); Hp=int((hmax-hmin)*100*PXCM)
    img=np.zeros((Hp,Wp,3),np.uint8)
    for fi in idx:
        f=F[fi]; t=th[f].copy()
        if t.max()-t.min()>np.pi: t[t<0]+=2*np.pi
        x=(t+np.pi)/(2*np.pi)*Wp; y=(hmax-h[f])/(hmax-hmin)*Hp
        x0,x1=int(np.floor(x.min())),int(np.ceil(x.max())); y0,y1=int(np.floor(y.min())),int(np.ceil(y.max()))
        gx,gy=np.meshgrid(np.arange(x0,x1+1)+.5,np.arange(y0,y1+1)+.5)
        den=(y[1]-y[2])*(x[0]-x[2])+(x[2]-x[1])*(y[0]-y[2])
        if abs(den)<1e-9: continue
        l0=((y[1]-y[2])*(gx-x[2])+(x[2]-x[1])*(gy-y[2]))/den
        l1=((y[2]-y[0])*(gx-x[2])+(x[0]-x[2])*(gy-y[2]))/den
        l2=1-l0-l1; ins=(l0>=-1e-3)&(l1>=-1e-3)&(l2>=-1e-3)
        if not ins.any(): continue
        u=l0*UV[f[0],0]+l1*UV[f[1],0]+l2*UV[f[2],0]; v=l0*UV[f[0],1]+l1*UV[f[1],1]+l2*UV[f[2],1]
        px=np.clip((u*TW).astype(int),0,TW-1); py=np.clip(((1-v)*TH).astype(int),0,TH-1)
        X=(gx[ins]-.5).astype(int)%Wp; Y=np.clip((gy[ins]-.5).astype(int),0,Hp-1)
        img[Y,X]=tex[py[ins],px[ins]]
    print(name,'radius cm',R*100,'circumference cm',circ*100,'length cm',(hmax-hmin)*100,'img',Wp,Hp)
    Image.fromarray(img).save(f'{out}/branch_{name}.png'); res.append(Image.fromarray(img))
# side-by-side like two pant legs
Hm=max(r.height for r in res); canvas=Image.new('RGB',(sum(r.width for r in res)+40,Hm),'white'); x=0
for r in res: canvas.paste(r,(x,0)); x+=r.width+40
canvas.save(out+'/legs_preview.png')
