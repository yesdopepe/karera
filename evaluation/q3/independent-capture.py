# Internal independent HTML/API metadata capture. Optional raw directory input named by posting ID.
GH=["8963786002","8556658002","8704363002","8962191002","8771512002","8773028002","8935315002","8916232002"]
LEV=["https://jobs.lever.co/getmidas/5934d4a2-14d7-4056-a336-b470b60df581/apply","https://jobs.lever.co/commencis/a034ff92-231b-4f01-9154-57614a7804e9/apply","https://jobs.lever.co/getmidas/79cce898-6063-43b2-819a-2f4072dd8bcb/apply","https://jobs.lever.co/getmidas/06b3a906-b139-41b7-b3a2-b794992af3f2/apply","https://jobs.lever.co/getmidas/bf57eb95-8942-47c7-aeb6-8ef2664a4308/apply","https://jobs.lever.co/commencis/138e71e4-2c35-451b-9c7e-967a609e100d/apply","https://jobs.lever.co/commencis/cd11e67d-ccce-427e-98c5-9e5f5e83d17a/apply"]
import json, subprocess, re, hashlib, sys, datetime, concurrent.futures, pathlib
from lxml import html
from html import unescape
def curl(url):
 r=subprocess.run(['curl','-sS','--proto','=https','--max-time','20','--max-filesize','2000000','-w','\n%{http_code}',url],stdout=subprocess.PIPE,stderr=subprocess.PIPE)
 raw,_,status=r.stdout.rpartition(b'\n')
 return int(status or '0'),raw,r.returncode
def norm(s):return ' '.join(s.split())
def c(cls):return 'contains(concat(" ",normalize-space(@class)," ")," '+cls+' ")'
def given(label,name,provider):
 # Approved synthetic facts declared before matching the product parser. Explicitly
 # do not map current location, screening/eligibility, education, statements or files.
 l=label.lower().strip()
 if provider=='greenhouse':
  if l in ['linkedin profile','linkedin url','linkedin profile url'] and re.fullmatch(r'question_\d+',name): return 'linkedinUrl'
  return {('first name','first_name'):'firstName',('last name','last_name'):'lastName',('email','email'):'email',('phone','phone'):'phone',('what is your current country of residence?',name):'residenceCountry'}.get((l,name))
 return {('full name','name'):'fullName',('email','email'):'email',('phone','phone'):'phone',('linkedin url','urls[LinkedIn]'):'linkedinUrl'}.get((l,name))
def ghparse(d):
 out=[]
 for key,pre in [('questions','q'),('location_questions','l'),('compliance','c')]:
  rows=d.get(key) or []
  if key=='compliance': rows=[q for envelope in rows for q in envelope.get('questions',[])]
  for i,q in enumerate(rows,1):
   f=[f for f in q['fields'] if f['type']!='input_hidden']
   if not f:continue
   label=norm(unescape(q['label'])); req='required' if q.get('required') is True else 'optional' if q.get('required') is False else 'unknown'
   group={'id':pre+str(i),'label':label,'kinds':[x['type'] for x in f],'names':[x['name'] for x in f],'requiredness':req,'evidence':['public-api-required-flag'] if req!='unknown' else [],'goldFact':given(label,f[0]['name'],'greenhouse') if key=='questions' and len(f)==1 else None}
   choices=[len(x.get('values',[])) for x in f]
   if any(choices):group['optionCounts']=choices
   if group['goldFact']=='residenceCountry':
    opts=[v['label'] for v in f[0].get('values',[]) if v.get('label') in ['Turkey','Türkiye']]
    if len(opts)==1:group['goldValue']=opts[0]
    else:group['goldFact']=None
   out.append(group)
 for i,q in enumerate((d.get('demographic_questions') or {}).get('questions') or [],1):
  out.append({'id':'d'+str(i),'label':'Demographic question '+str(i),'kinds':['demographic'],'names':[],'requiredness':'required' if q.get('required') is True else 'optional' if q.get('required') is False else 'unknown','evidence':['public-api-required-flag'] if type(q.get('required')) is bool else [],'goldFact':None})
 active=[x for x in d.get('data_compliance') or [] if any(x.get(k) is True for k in ['requires_consent','requires_processing_consent','requires_retention_consent'])]
 if active:out.append({'id':'consent','label':'Privacy and consent','kinds':['consent'],'names':[],'requiredness':'unknown','evidence':['policy-shape-not-field-level'],'goldFact':None})
 return out
def levparse(content):
 main=html.fromstring(content)
 [frm]=main.xpath('//form[@id="application-form"]')
 out=[]
 for i,li in enumerate(frm.xpath('.//li['+c('application-question')+']'),1):
  if any(e.get('hidden') is not None or 'hidden' in (e.get('class') or '').split() or e.get('aria-hidden')=='true' for e in [li,*li.iterancestors()]):continue
  f=li.xpath('.//input[not(@type="hidden" or @type="submit" or @type="button")]|.//textarea|.//select')
  f=[x for x in f if x.get('name') and not x.get('disabled') is not None and x.get('hidden') is None]
  if not f:continue
  names=list(dict.fromkeys(x.get('name') for x in f))
  if len(names)!=1:raise ValueError('ambiguous row with multiple independent named inputs')
  name=names[0]
  labels=li.xpath('./*//*[ '+c('application-label')+' ]')
  consent=name.startswith('consent[')
  label=norm(labels[0].text_content()).rstrip('✱*').strip() if labels else 'Future-contact consent' if consent else None
  if not label:raise ValueError('unlabeled candidate group')
  evidence=[]
  if any(x.get('required') is not None for x in f):evidence.append('native-required-attribute')
  if any(x.get('aria-required')=='true' for x in f):evidence.append('aria-required-attribute')
  if li.xpath('.//*['+c('required')+']'):evidence.append('visible-required-marker')
  if li.xpath('.//*['+c('required-field')+']'):evidence.append('required-wrapper')
  conditional=bool(re.search(r'(?i)\bif other\b|\bif yes\b|\bif no\b',label)) and not evidence
  kind='location-widget' if any('location-input' in (x.get('class') or '').split() for x in f) else 'consent' if consent else f[0].get('type',f[0].tag)
  group={'id':'l'+str(i),'label':label,'kinds':[kind],'names':names,'requiredness':'required' if evidence else 'conditional' if conditional else 'optional','evidence':evidence or ['static-no-required-marker'],'goldFact':given(label,name,'lever') if kind not in ('location-widget','consent') else None}
  options=[o for x in f for o in x.xpath('.//option[@value and @value!=""]')]
  if options:group['optionCounts']=[len(options)]
  if kind in ['radio','checkbox']:group['optionCounts']=[len(f)]
  out.append(group)
 return out
def fetch(entry):
 provider,url,id=entry
 if len(sys.argv)>1:
  x=pathlib.Path(sys.argv[1])/(id+('.json' if provider=='greenhouse' else '.html'))
  if x.is_file(): status,raw,code=200,x.read_bytes(),0
  else: status,raw,code=0,b'',1
 else: status,raw,code=curl(url)
 out={'provider':provider,'postingId':id,'source':url,'capturedUtc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'httpStatus':status,'state':'blocked'}
 if status!=200 or code:
  out['reason']='get unavailable';return out
 try:
  d=json.loads(raw) if provider=='greenhouse' else None
  if d is not None and (str(d.get('id'))!=id or not isinstance(d.get('questions'),list)):raise ValueError('unverified posting id or question list')
  groups=ghparse(d) if provider=='greenhouse' else levparse(raw)
  if not groups:raise ValueError('no candidate groups')
  out.update(state='observed',sourceSha256=hashlib.sha256(raw).hexdigest(),groups=groups)
  if d is not None:out.update(title=d['title'],postingUrl=d['absolute_url'])
 except Exception as e:
  out.update(reason=f'{type(e).__name__}: {str(e)}')
 return out
candidates=[('greenhouse','https://boards-api.greenhouse.io/v1/boards/gitlab/jobs/'+id+'?questions=true',id) for id in GH]+[('lever',url,url.split('/')[-2]) for url in LEV]
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
 for f in ex.map(fetch,candidates):
  print(json.dumps(f,ensure_ascii=False,separators=(',',':')))
