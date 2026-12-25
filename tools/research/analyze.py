import csv,numpy as np,datetime as dt,warnings;warnings.simplefilter('ignore')
from scipy.stats import rankdata
R=list(csv.DictReader(open('sets.csv')));N=len(R)
def col(k): return np.array([float(r[k]) if r.get(k) not in(None,'') else np.nan for r in R])
lat,lon,y=col('lat'),col('lon'),col('wahoo');d=[dt.date.fromisoformat(r['date']) for r in R];yr=np.array([q.year for q in d]);mo=np.array([q.month for q in d]);wk=np.array([q.toordinal()//7 for q in d])
reg=np.where(lon<-81.3,np.where(lat>24.6,0,1),np.where(lat<25.5,2,np.where(lat<28.8,3,4)))
z=-np.load('/home/claude/w/data/depth_raw.npz')['z'].astype(np.float32)*3.281;dep=z[2::5,2::5]
H_,W_=dep.shape;inb=(lat<31)&(lat>24.3)&(lon>-84.5)&(lon<-78.9);ly=np.clip(((31-lat)/6.7*H_).astype(int),1,H_-2);lx=np.clip(((lon+84.5)/5.6*W_).astype(int),1,W_-2)
from scipy import ndimage as nd
ds=nd.gaussian_filter(np.clip(dep,0,6000),1);gy,gx=np.gradient(ds);slope=np.where(inb,np.hypot(gy/(6.7*60/H_),gx/(5.6*53/W_))[ly,lx],np.nan);D=np.where(inb,dep[ly,lx],np.nan)
ec=nd.distance_transform_edt(~((dep>500)&(dep<700)))[ly,lx]*.75;ec=np.where(inb,ec,np.nan)   # nm to the 600 ft edge
X={k:col(k) for k in['ssh','sshg','spd','shear','conv','conv3','vort','t2','t45','t100','t200','wu0','wv0','wu3','wv3','ws3','e0','e1','e2','e3','e5','e7','s0']}
T=np.array([col(k) for k in('t2','t8','t15','t30','t45','t70','t100','t200')]);Z=np.array([2,8,15,30,45,70,100,200.])
def iso(v):
    out=np.full(N,np.nan)
    for i in range(N):
        t=T[:,i];ok=np.isfinite(t)
        if ok.sum()<2: continue
        t,zz=t[ok],Z[ok]
        if t[0]<v: out[i]=0;continue
        b=np.where(t<v)[0];out[i]=zz[-1] if not len(b) else np.interp(-v,[-t[b[0]-1],-t[b[0]]],[zz[b[0]-1],zz[b[0]]])
    return out*3.281
X['warm72']=iso(72);X['warm68']=iso(68);X['mix']=iso(-99)
mix=np.full(N,np.nan)
for i in range(N):
    t=T[:,i];ok=np.isfinite(t)
    if ok.sum()>=2:
        tt,zz=t[ok],Z[ok];b=np.where(tt<tt[0]-1.8)[0];mix[i]=(zz[-1] if not len(b) else np.interp(-(tt[0]-1.8),[-tt[b[0]-1],-tt[b[0]]],[zz[b[0]-1],zz[b[0]]]))*3.281
X['mix']=mix;X['slope']=slope;X['logdep']=np.log2(np.clip(D,60,20000));X['edge600']=ec
E_=np.array([X[k] for k in('e0','e1','e2','e3','e5','e7')]);X['hold']=np.nanmean(E_>1,axis=0);X['hold'][~np.isfinite(X['e0'])]=np.nan;X['emean']=np.nanmean(E_,axis=0)
on=np.where(lon<-81.3,X['wu3'],-X['wu3']);X['onshore3']=on  # toward Florida
def base(src):
    a=y[src].mean();p=np.zeros(N)
    for r in range(5):
        m=reg==r;rr=(y[src&m].sum()+30*a)/((src&m).sum()+30)
        for k in range(1,13):
            c=src&m&(mo==k);p[m&(mo==k)]=(y[c].sum()+25*rr)/(c.sum()+25)
    return p
def fit(F,yy,o):
    A=np.column_stack([np.ones(len(yy))]+F);t=np.zeros(A.shape[1])
    for _ in range(40):
        p=1/(1+np.exp(-(o+A@t)));H=(A*(p*(1-p))[:,None]).T@A+np.eye(A.shape[1])*1e-3;s=np.linalg.solve(H,A.T@(yy-p)-1e-3*t);s=np.clip(s,-1,1);t+=s
        if abs(s).max()<1e-7: break
    return t
def auc(s,yy):
    r=rankdata(s);n=yy.sum();return (r[yy==1].sum()-n*(n+1)/2)/(n*(len(yy)-n))
lg=lambda p:np.log(p/(1-p))
rng=np.random.default_rng(3)
if __name__=='__main__':
    print('sets',N,'wahoo',int(y.sum()),'ocean',int(np.isfinite(X['spd']).sum()),'edges',int(np.isfinite(X['e0']).sum()))
    P=base(np.ones(N,bool));cut=np.quantile
    print('%-9s %6s %5s  %-20s %-18s %s'%('factor','n','w','OR per SD (95%)','early / late OR','AUC gain on 2001-05 | obs/exp by fifth'))
    for k in['t2','warm72','warm68','mix','t100','t200','ssh','sshg','vort','spd','shear','conv','conv3','slope','logdep','edge600','ws3','onshore3','wv3','e0','emean','hold']:
        x=X[k];ok=np.isfinite(x)
        if ok.sum()<500: print(k,'too few');continue
        lo,hi=cut(x[ok],[.01,.99]);v=np.clip(x,lo,hi);v=(v-v[ok].mean())/v[ok].std();b=fit([v[ok]],y[ok],lg(P[ok]))[1]
        g=wk*10+reg;ug,inv=np.unique(g[ok],return_inverse=True);bs=[];idx=np.argsort(inv,kind='stable');st=np.searchsorted(inv[idx],np.arange(len(ug)+1));vo,yo,po=v[ok],y[ok],lg(P[ok])
        for _ in range(120):
            c=np.bincount(rng.integers(0,len(ug),len(ug)),minlength=len(ug))[inv];q=np.repeat(np.arange(len(vo)),c);bs.append(fit([vo[q]],yo[q],po[q])[1])
        l,h=np.exp(np.quantile(bs,[.025,.975]))
        split=2004 if k in('e0','emean','hold') else 2001
        e,la=ok&(yr<split),ok&(yr>=split);Pe=base(yr<split);be=fit([v[e]],y[e],lg(Pe[e]))[1];bl=fit([v[la]],y[la],lg(Pe[la]))[1];ga=auc(lg(Pe[la])+be*v[la],y[la])-auc(lg(Pe[la]),y[la])
        qs=cut(x[ok],[0,.2,.4,.6,.8,1]);oe=[]
        for i in range(5):
            m=ok&(x>=qs[i])&((x<qs[i+1]) if i<4 else (x<=qs[5]));oe.append('%.2g:%.2f'%(np.median(x[m]) if m.any() else np.nan,y[m].sum()/max(P[m].sum(),1e-9)))
        print('%-9s %6d %5d  %.2f (%.2f-%.2f)     %.2f / %.2f        %+.3f | %s'%(k,ok.sum(),y[ok].sum(),np.exp(b),l,h,np.exp(be),np.exp(bl),ga,'  '.join(oe)))
