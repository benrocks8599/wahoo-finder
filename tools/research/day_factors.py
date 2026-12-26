import pandas as pd,numpy as np
from sklearn.metrics import roc_auc_score as auc
import statsmodels.api as sm
d=pd.read_pickle('f.pkl');d['w']=d.w.astype(int)
C={31:'jax',89:'jax',109:'jax',35:'volusia',127:'volusia',9:'brevard',61:'treasure',111:'treasure',85:'treasure',99:'palm',11:'broward',86:'dade',87:'keys'}
d['coast']=d.cnty.map(C);d=d[d.coast.notna()]
x=pd.read_csv('days.csv').sort_values(['coast','date'])
x['dp']=x.groupby('coast').press.diff();x['sst']=x.sst*1.8+32
x['f']=pd.to_datetime(x.date);x['doy']=x.f.dt.dayofyear
cl=x.groupby(['coast','doy']).sst.mean().unstack(0).rolling(31,center=True,min_periods=1).mean()
x['an']=x.sst-[cl.at[a,b] if b in cl else np.nan for a,b in zip(x.doy,x.coast)]
x['dsst3']=x.sst-x.groupby('coast').sst.shift(3)
x['north']=x.wind*np.cos(np.radians(x.dir));x['east']=x.wind*np.sin(np.radians(x.dir))
d=d.merge(x[['coast','date','sst','an','dsst3','press','dp','wind','north','east','cloud']],on=['coast','date'],how='left');print(len(d),d.sst.notna().mean(),d.dp.notna().mean())
d['off']=np.log(d.e/(1-d.e));ys=sorted(d.y.unique());rng=np.random.default_rng(1)
def ratio(col,bins):
  q=d[d[col].notna()].copy();q['b']=pd.cut(q[col],bins);G=q.groupby(['y','b'],observed=False)[['w','e']].sum()
  t=G.groupby('b',observed=False).sum();A=np.array([G.loc[y].values for y in q.y.unique()])
  bs=[];
  for _ in range(800):
    z=A[rng.integers(0,len(A),len(A))].sum(0);bs.append(z[:,0]/z[:,1])
  t['n']=q.groupby('b',observed=False).size();t['ratio']=t.w/t.e;t['lo'],t['hi']=np.nanpercentile(bs,[2.5,97.5],axis=0);print('\n'+col);print(t.round(2).to_string())
ratio('sst',[50,68,70,72,74,76,78,80,82,84,90]);ratio('an',[-12,-2,-1,-.4,.4,1,2,12]);ratio('dp',[-20,-3,-1.5,-.5,.5,1.5,3,20]);ratio('press',[980,1012,1015,1018,1021,1050]);ratio('wind',[0,5,8,11,14,18,50]);ratio('north',[-40,-10,-4,4,10,40]);ratio('east',[-40,-8,-3,3,8,40]);ratio('cloud',[-1,20,50,80,101])
for r in ['northeast','se_central','straits','keys']:
  q=d[(d.r==r)&d.an.notna()];b=pd.cut(q.sst,[50,70,74,77,80,83,90]);print(r,(q.groupby(b,observed=False).w.sum()/q.groupby(b,observed=False).e.sum()).round(2).tolist(),q.groupby(b,observed=False).w.sum().tolist())
# held-out-year value of each
F={'old press':lambda q:(q.dp<=-1.5)*np.log(1.17)}
q=d.dropna(subset=['sst','dp','wind','dsst3','cloud','north']).copy();b0=auc(q.w,q.new);print('\nbase',round(b0,4))
q['s0']=np.log(q.new/(1-q.new));print('app barometer',round(auc(q.w,q.s0+(q.dp<=-1.5)*np.log(1.17))-b0,4))
tc=np.interp(q.sst,[62,66,70,75,86,90],[.1,.4,.75,1,1,.8]);print('app temp curve',round(auc(q.w,q.s0+np.log(tc))-b0,4))
def cv(cols):
  s=np.zeros(len(q));win=0
  for y in ys:
    i=(q.y==y).values
    if not i.any():continue
    X=sm.add_constant(q[cols].values);m=sm.GLM(q.w.values[~i],X[~i],family=sm.families.Binomial(),offset=q.s0.values[~i]).fit();s[i]=q.s0.values[i]+X[i][:,1:]@m.params[1:]
    if q.w[i].sum()>5:win+=auc(q.w[i],s[i])>auc(q.w[i],q.s0[i])
  return round(auc(q.w,s)-b0,4),win,m.params[1:].round(3)
q['an2']=q.an**2;q['w2']=q.wind**2;q['ms']=np.sin(2*np.pi*(q.oct/8));q['mc']=np.cos(2*np.pi*(q.oct/8))
for c in [['an'],['an','an2'],['dsst3'],['dp'],['press'],['wind'],['wind','w2'],['north'],['east'],['north','east'],['cloud'],['ms','mc']]:print(c,cv(c))
q['hi']=(q.wind>14)*1.;q['v']=np.clip(q.wind-11,0,9);q['rise']=(q.dp>3)*1.;q['fall']=(q.dp<=-1.5)*1.;q['coldc']=np.clip(q.an,-3,3)
for c in [['hi'],['v'],['rise'],['fall'],['v','rise'],['v','rise','an'],['v','rise','coldc','ms','mc'],['v','north']]:print(c,cv(c))
q['nn']=q.north
m=sm.GLM(q.w,sm.add_constant(q[['v','rise','fall','coldc','north','ms','mc']]),family=sm.families.Binomial(),offset=q.s0).fit(cov_type='cluster',cov_kwds={'groups':q.y.values});print(m.summary().tables[1])
print('years',len(ys))
for r in ['northeast','se_central','straits','keys']:
  z=q[q.r==r];print(r,'windy',int(z.w[z.hi==1].sum()),round(z.w[z.hi==1].sum()/z.e[z.hi==1].sum(),2),'rise',round(z.w[z.rise==1].sum()/z.e[z.rise==1].sum(),2),'warm>1.5',round(z.w[z.an>1.5].sum()/z.e[z.an>1.5].sum(),2),'cold<-1.5',round(z.w[z.an<-1.5].sum()/z.e[z.an<-1.5].sum(),2))
for h in [q[q.far]]:print('beyond 3mi windy',h.w[h.hi==1].sum()/h.e[h.hi==1].sum()/(h.w.sum()/h.e.sum()))
def final(c):
  s=np.zeros(len(q))
  for y in ys:
    i=(q.y==y).values;X=sm.add_constant(q[c].values);k=sm.GLM(q.w.values[~i],X[~i],family=sm.families.Binomial(),offset=q.s0.values[~i]).fit();s[i]=q.s0.values[i]+X[i][:,1:]@k.params[1:]
  return s
top=lambda s:q.w[pd.Series(s,index=q.index).rank(pct=True)>.8].sum()/q.w.sum()
M=np.sqrt([1,.85,.83,1.23,1.58,1.4,.98,1.09])
app=q.s0+np.log(M[q.oct])+np.where(q.dp>3,np.log(.8),0)-.08*q.v+np.log(np.interp(q.sst,[62,66,70,86,90],[.3,.6,1,1,.9]))
oldapp=np.log(q.old)+np.log(M[q.oct])+np.where(q.dp<=-1.5,np.log(1.17),0)+np.log(np.interp(q.sst,[62,66,70,75,86,90],[.1,.4,.75,1,1,.8]))
hs=final(['v','rise','ms','mc'])
for n,s in dict(oldapp=oldapp,season=q.s0,heldout=hs,app=app).items():print(n,'AUC',round(auc(q.w,s),3),'top fifth',round(top(s),3))
print('wind>14 raw',q.w[q.hi==1].sum()/q.e[q.hi==1].sum()/(q.w.sum()/q.e.sum()))
ba=[];gy={y:np.where(q.y==y)[0] for y in ys}
for _ in range(200):
  I=np.concatenate([gy[y] for y in rng.choice(ys,len(ys))]);ba.append(auc(q.w.values[I],hs[I])-auc(q.w.values[I],q.s0.values[I]))
print('day factors gain CI',np.percentile(ba,[2.5,97.5]).round(4))
