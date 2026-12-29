# 把下载的原始行情整理成 tools/entry-study.js 读的格式（每个周期一个 json，{"bars": [[时间,开,高,低,收,量], ...]}）。
#   python tools/entry-data.py var/entry-study var/entry-study/out
# 要有：xau/年-月.bi5（Dukascopy 黄金现货 1 小时）、btc-1h.json（Binance）、gc-60m.json 和 gc-1d.json（Yahoo 原样）；缺的跳过。
# 中间缺月份时只用缺口之前连续的那一段；还没收盘的那根去掉。
import json,lzma,struct,sys,os,calendar,datetime as D
src,out=sys.argv[1:3]
def key4(t): return t//14400000*14400000
def day(t):
    d=(t+7200000)//86400000            # 22:00 UTC 起算下一个交易日
    w=(d+3)%7                          # 0=周一
    if w==6: d+=1
    if w==5: d-=1
    return d*86400000
def wk(t): return (t-345600000)//604800000*604800000+345600000
def mo(t):
    x=D.datetime.fromtimestamp(t/1000,D.timezone.utc); return calendar.timegm((x.year,x.month,1,0,0,0))*1000
def agg(b,k):
    o=[]
    for r in b:
        t=k(r[0])
        if o and o[-1][0]==t:
            x=o[-1];x[2]=max(x[2],r[2]);x[3]=min(x[3],r[3]);x[4]=r[4];x[5]+=r[5]
        else:o.append([t]+r[1:])
    return o
def save(name,h,dk,d=None):
    d=d or agg(h,dk);os.makedirs(f'{out}/{name}',exist_ok=True)
    for tf,b in {'1h':h,'4h':agg(h,key4),'1d':d,'1w':agg(d,wk),'1M':agg(d,mo)}.items():
        assert all(b[i][0]<b[i+1][0] for i in range(len(b)-1)),tf
        json.dump({'bars':b},open(f'{out}/{name}/{tf}.json','w'));f=lambda t:D.datetime.fromtimestamp(t/1000,D.timezone.utc).strftime('%F %H')
        print(name,tf,len(b),f(b[0][0]),f(b[-1][0]))
now=D.datetime.now(D.timezone.utc).timestamp()*1000
x=[];last=None
for f in sorted(os.listdir(src+'/xau')) if os.path.isdir(src+'/xau') else []:
    y,m=map(int,f[:-4].split('-'))
    if last is not None and y*12+m!=last+1: print('缺口，xau 用到',last);break
    last=y*12+m;raw=open(f'{src}/xau/{f}','rb').read()
    if not raw: continue
    try: raw=lzma.decompress(raw)
    except Exception as e: print('bad',f,e);continue
    base=calendar.timegm((y,m,1,0,0,0))*1000
    for i in range(0,len(raw),24):
        s,o,c,l,h,v=struct.unpack('>5If',raw[i:i+24])
        t=base+s*1000
        if v>0 and t+3600000<=now: x.append([t,o/1000,h/1000,l/1000,c/1000,v])
if x: x.sort();save('xau',x,day)
if os.path.exists(src+'/btc-1h.json'):
  b=[r for r in json.load(open(src+'/btc-1h.json')) if r[0]+3600000<=now]
  save('btc',b,lambda t:t//86400000*86400000)

def yahoo(f,k,step):
    r=json.load(open(f))['chart']['result'][0];q=r['indicators']['quote'][0];m={}
    for i,t in enumerate(r['timestamp']):
        v=[q[c][i] for c in ('open','high','low','close')]
        if any(not a or a<=0 for a in v): continue
        t=k(t*1000)
        if t+step<=now: m[t]=[t,v[0],max(v),min(v),v[3],q['volume'][i] or 0]
    return [m[t] for t in sorted(m)]
if os.path.exists(src+'/gc-60m.json') and os.path.exists(src+'/gc-1d.json'):
  save('gc',yahoo(src+'/gc-60m.json',lambda t:t//3600000*3600000,3600000),None,yahoo(src+'/gc-1d.json',lambda t:(t-10800000)//86400000*86400000,86400000))
