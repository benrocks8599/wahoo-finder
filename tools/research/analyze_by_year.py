from analyze import *
yy=y;P=base(np.ones(N,bool));near=np.exp(-ec/2.5);X['near600']=near;X['deep']=(D>1500)*1.;X['shal']=np.where(np.isfinite(D),(D<700)*1.,np.nan)
def cv(keys,sub=None,tr=None):
    M=np.column_stack([X[k] for k in keys]);ok=np.isfinite(M).all(1)
    if sub is not None: ok&=sub
    M=np.clip(M,np.quantile(M[ok],.01,axis=0),np.quantile(M[ok],.99,axis=0));M=(M-M[ok].mean(0))/M[ok].std(0)
    s0=np.full(N,np.nan);s1=s0.copy();Y=[v for v in np.unique(yr[ok]) if y[ok&(yr==v)].sum()>=8];C=[]
    for v in Y:
        a,b=ok&(yr!=v),ok&(yr==v);Q=base(yr!=v);t=fit([M[a,i] for i in range(len(keys))],y[a],lg(Q[a]));C.append(t[1:]);s0[b]=lg(Q[b]);s1[b]=s0[b]+M[b]@t[1:]
    m=np.isfinite(s1);g=[auc(s1[m&(yr==v)],y[m&(yr==v)])-auc(s0[m&(yr==v)],y[m&(yr==v)]) for v in Y]
    def top(s):
        q=s>=np.quantile(s[m],.8);return y[m&q].sum()/y[m].sum()
    print('%-34s n%6d w%5d AUC %.3f -> %.3f  years better %d/%d  top fifth holds %.0f%% -> %.0f%%  coef %s'%('+'.join(keys),m.sum(),y[m].sum(),auc(s0[m],y[m]),auc(s1[m],y[m]),sum(q>0 for q in g),len(g),100*top(s0),100*top(s1),np.round(np.mean(C,0),2)))
print('leave one year out')
for k in['warm68','t100','mix','ssh','sshg','vort','spd','shear','conv','conv3','slope','near600','shal','logdep','ws3','onshore3','wv3','e0','hold','emean']: cv([k])
print('together')
cv(['warm68','ssh']);cv(['warm68','near600']);cv(['e0','hold']);cv(['e0','warm68']);cv(['e0','warm68','near600']);cv(['warm68','ssh','sshg','vort'])
print('by region, warm68 and ssh')
for r,n in enumerate(['gulf','keys','straits','se','ne']):
    if y[reg==r].sum()>40: print(n);cv(['warm68'],reg==r);cv(['ssh'],reg==r)
m=np.isfinite(X['warm68']);print('corr warm68-ssh',np.corrcoef(X['warm68'][m],X['ssh'][m])[0,1])
o=np.isfinite(D)
for a,b in[(0,300),(300,500),(500,700),(700,1000),(1000,1500),(1500,2500),(2500,9e9)]:
    q=o&(D>=a)&(D<b);print('depth',a,b,'n',q.sum(),'w',int(y[q].sum()),'x%.2f'%(y[q].sum()/P[q].sum()))
