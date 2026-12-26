import pandas as pd,numpy as np
d=pd.read_csv('trips.csv',low_memory=False)
d['dt']=pd.to_datetime(d.date,errors='coerce');d=d[d.dt.notna()&d.cnty.notna()].copy()
R={}
for k,c in dict(northeast=[31,89,109,35,127],se_central=[9,61,111,85,99,11],straits=[86],keys=[87],gulf=[71,21,115,81,57,103,101,53,17,15],panhandle=[5,33,91,113,131,45]).items():
  for x in c:R[x]=k
d['r']=d.cnty.map(R);d=d[d.r.notna()]
d['w']=(d.wahoo>0).astype(int);t=d.prim1.fillna('')+'|'+d.prim2.fillna('')
d['tw']=t.str.contains('WAHOO')
d['tp']=t.str.contains('WAHOO|DOLPHIN|BLACKFIN|SAILFISH|YELLOWFIN|MARLIN|TUNA|BILLFISH')
d['pel']=d.tp|(d[['mahi','blackfin','skipjack','yellowfin','sail','wahoo']]>0).any(axis=1)
d['m']=d.dt.dt.month;d['y']=d.dt.dt.year;d['far']=d.area_x.isin([2,4])
d.to_pickle('d.pkl')
pd.set_option('display.width',220)
def tab(x,n):
  g=x.groupby(['r','m']).w.agg(['sum','size']);r=(100*g['sum']/g['size']).unstack().round(1);r['n']=x.groupby('r').size();r['wahoo']=x.groupby('r').w.sum();print('\n'+n);print(r.to_string());print(g['sum'].unstack().to_string())
tab(d[d.pel],'offshore (targeting or caught pelagics) %')
tab(d[d.far],'all boats >3 or >10 mi %')
tab(d[d.tp],'said they targeted pelagics %')
tab(d[d.tw],'said wahoo %')
print('winter/summer by era');x=d[d.pel&d.r.isin(['se_central','straits','keys'])];x=x.assign(s=np.where(x.m.isin([11,12,1,2,3]),'NovMar',np.where(x.m.isin([6,7,8]),'JunAug','oth')),e=x.y//6*6)
print((100*x.groupby(['e','s']).w.mean().unstack()).round(2))
# ---- c.py: compare with the old longline curve
import pandas as pd,numpy as np
from sklearn.metrics import roc_auc_score as auc
d=pd.read_pickle('d.pkl');d=d[d.pel&(d.r!='panhandle')].copy()
B=dict(gulf=[6.7,5.6,5.2,6.9,12.7,21.9,25.8,20.0,12.0,7.9,6.9,7.1],keys=[2.7,2.2,2.1,2.8,5.4,9.8,11.9,8.9,5.1,3.2,2.8,2.9],straits=[3.3,2.7,2.5,3.4,6.4,11.7,14.1,10.5,6.1,3.9,3.4,3.5],se_central=[2.7,2.2,2.1,2.8,5.3,9.8,11.8,8.8,5.0,3.2,2.8,2.9],northeast=[3.9,3.3,3.0,4.1,7.7,13.8,16.6,12.5,7.3,4.7,4.1,4.2])
S=dict(gulf=([12,1,2],1.3),keys=([10,11,12,1,2],1.5),straits=([10,11,12,1,2],1.5),se_central=([7,8,9],1.3),northeast=([11,12,1,2,3],2))
d['old']=[B[r][m-1]*(S[r][1] if m in S[r][0] else 1) for r,m in zip(d.r,d.m)]
W=np.array([.25,.5,.25])
def fit(x,k=8):   # smoothed month shape by region, shrunk toward the region mean
  o={}
  allr=x.w.mean()
  for r in B:
    q=x[x.r==r];s=q.groupby('m').w.sum().reindex(range(1,13),fill_value=0).values.astype(float);n=q.groupby('m').size().reindex(range(1,13),fill_value=0).values.astype(float)
    # panel over neighbouring months
    sm=lambda v:.5*np.roll(v,1)+v+.5*np.roll(v,-1)
    reg=(s.sum()+k*.5)/(n.sum()+k*.5/allr)
    o[r]=(sm(s)+k)/(sm(n)+k/reg)
  return o
d['new']=0.
for y in d.y.unique():
  o=fit(d[d.y!=y]);i=d.y==y;d.loc[i,'new']=[o[r][m-1] for r,m in zip(d.r[i],d.m[i])]
top=lambda s:d.w[s.rank(pct=True,method='average')>.8].sum()/d.w.sum()
print('all  old AUC %.3f new %.3f | top fifth old %.2f new %.2f'%(auc(d.w,d.old),auc(d.w,d.new),top(d.old),top(d.new)))
for r,q in d.groupby('r'):
  if q.w.sum()>5:print(r,len(q),q.w.sum(),'old %.3f new %.3f'%(auc(q.w,q.old),auc(q.w,q.new)))
rng=np.random.default_rng(0);c=pd.factorize(d.date+d.cnty.astype(str))[0]
# bootstrap by year
ys=d.y.unique();v=[]
g={y:d[d.y==y] for y in ys}
for _ in range(300):
  q=pd.concat([g[y] for y in rng.choice(ys,len(ys))]);v.append(auc(q.w,q.new)-auc(q.w,q.old))
print('gain CI',np.percentile(v,[2.5,97.5]).round(3))
o=fit(d)
for r in o:print(r,(100*o[r]).round(1))
# Moon
ph=((d.dt+pd.Timedelta(hours=17)-pd.Timestamp('2000-01-06 18:14')).dt.total_seconds()/86400/29.530588853)%1
d['oct']=(np.floor(ph*8+.5)%8).astype(int)
e=pd.Series([o[r][m-1] for r,m in zip(d.r,d.m)],index=d.index)
t=pd.DataFrame(dict(o=d.w,e=e,q=d.oct)).groupby('q').sum();t['ratio']=t.o/t.e
bs=[];db={y:pd.DataFrame(dict(o=d.w,e=e,q=d.oct))[d.y==y].groupby('q').sum().reindex(range(8),fill_value=0) for y in ys}
for _ in range(500):
  z=sum(db[y] for y in rng.choice(ys,len(ys)));bs.append((z.o/z.e).values)
t['lo'],t['hi']=np.percentile(bs,[2.5,97.5],axis=0);print(t.round(2).to_string());print('app moon',[1,.85,.83,1.23,1.58,1.4,.98,1.09])
M=np.sqrt([1,.85,.83,1.23,1.58,1.4,.98,1.09]);print('new+moon AUC %.4f vs %.4f'%(auc(d.w,d.new*M[d.oct]),auc(d.w,d.new)))
d['e']=e;d.to_pickle('f.pkl')
g=d[(d.r=='gulf')];print('gulf NovMar',g[g.m.isin([11,12,1,2,3])].w.agg(['size','sum']).tolist());print(g[g.w==1][['date','cnty','area_x','mode']].to_string())
