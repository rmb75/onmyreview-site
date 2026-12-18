/* data.js — modèle, données d'exemple et moteur de détection */
'use strict';
var IAM = (function(){
const DAY = 864e5;
function today(){const d=new Date();d.setHours(0,0,0,0);return d}
function iso(d){if(!d)return '';d=new Date(d);if(isNaN(d))return '';return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function addDays(d,n){return new Date(new Date(d).getTime()+n*DAY)}
function parseDate(v){
  if(v==null||v==='')return '';
  if(v instanceof Date)return isNaN(v)?'':iso(v);
  if(typeof v==='number'){ if(v>20000&&v<80000){return iso(new Date(Math.round((v-25569)*DAY)+new Date().getTimezoneOffset()*6e4))} return ''}
  const s=String(v).trim();if(!s||/^(never|jamais|-|n\/a|null)$/i.test(s))return '';
  let m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);if(m)return m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');
  m=s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/);if(m){let y=m[3].length===2?'20'+m[3]:m[3];return y+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0')}
  const d=new Date(s);return isNaN(d)?'':iso(d)
}
function daysSince(s){if(!s)return Infinity;const d=new Date(s+'T00:00:00');return Math.floor((today()-d)/DAY)}
function norm(s){return String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9@._-]+/g,' ').trim()}
function uid(p){return p+Date.now().toString(36)+Math.random().toString(36).slice(2,7)}

/* ---------- Données d'exemple ---------- */
function rng(seed){return function(){seed=(seed*1664525+1013904223)%4294967296;return seed/4294967296}}
function sample(){
  const r=rng(42),pick=a=>a[Math.floor(r()*a.length)],T=today();
  const first=['Camille','Hugo','Léa','Lucas','Chloé','Nathan','Inès','Thomas','Manon','Julien','Sarah','Antoine','Emma','Maxime','Clara','Nicolas','Jade','Romain','Alice','Mehdi','Zoé','Karim','Laura','Paul','Fatou','Olivier','Amandine','Yanis','Margaux','Rémi','Aïcha','Sébastien','Pauline','Bastien','Mélanie','Victor','Élodie','Samuel','Nora','Guillaume','Lina','Arnaud','Hélène','Quentin','Sofia','Damien','Anaïs','Bruno'];
  const last=['Martin','Bernard','Dubois','Thomas','Robert','Richard','Petit','Durand','Leroy','Moreau','Simon','Laurent','Lefebvre','Michel','Garcia','David','Bertrand','Roux','Vincent','Fournier','Morel','Girard','André','Mercier','Diallo','Blanc','Guerin','Boyer','Garnier','Chevalier','Benali','Francois','Legrand','Gauthier','Perrin','Robin','Clement','Morin','Nicolas','Henry','Roussel','Mathieu','Gautier','Masson','Marchand','Duval','Denis','Lemaire'];
  const depts=['Direction','IT','Finance','Achats','Ventes','Marketing','RH','Support','Juridique'];
  const titles={Direction:'Directeur général',IT:'Ingénieur',Finance:'Comptable',Achats:'Acheteur',Ventes:'Commercial',Marketing:'Chargé marketing',RH:'Chargé RH',Support:'Agent support',Juridique:'Juriste'};
  const heads={Direction:'PDG',IT:'DSI',Finance:'DAF',Achats:'Responsable achats',Ventes:'Responsable des ventes',Marketing:'Responsable marketing',RH:'DRH',Support:'Responsable support',Juridique:'Responsable juridique'};
  const people=[];
  const mk=(i,dept,mgr,title)=>{const fn=first[i],ln=last[i];const login=(fn[0]+'.'+ln).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
    const p={id:'E'+String(1001+i),name:fn+' '+ln,email:login+'@entreprise.fr',dept,title,manager:mgr,status:'Actif',endDate:'',type:'Interne',login};people.push(p);return p};
  const dg=mk(0,'Direction','', 'PDG');
  const headP={};let i=1;
  for(const d of depts.slice(1)){headP[d]=mk(i++,d,dg.id,heads[d])}
  const sizes={IT:8,Finance:6,Achats:4,Ventes:6,Marketing:4,RH:3,Support:4,Juridique:2};
  for(const d of Object.keys(sizes)){for(let k=0;k<sizes[d];k++){if(i>=first.length)break;mk(i++,d,headP[d].id,titles[d])}}
  // RSSI and IAM admin within IT
  const it=people.filter(p=>p.dept==='IT'&&p.manager===headP.IT.id);
  it[0].title='RSSI';it[1].title='Administrateur IAM';it[2].title='Administrateur systèmes';
  // leavers & externals
  const leavers=[people[14],people[27],people[33],people[40]];
  leavers.forEach((p,k)=>{p.status='Sorti';p.endDate=iso(addDays(T,-(12+k*25)))});
  [people[20],people[38]].forEach(p=>{p.type='Externe'});
  people[38].endDate=iso(addDays(T,-5));// contrat expiré mais statut actif
  people[45]&&(people[45].dept='Ventes',people[45].manager=headP.Ventes.id,people[45].title='Commercial',people[45].mobility='Ancien poste : Finance (muté il y a 2 mois)');

  const apps=[
    {id:'APP1',name:'Jira',owner:headP.IT.id,backup:it[3].id,crit:'Moyenne',desc:'Gestion de projets et tickets'},
    {id:'APP2',name:'Confluence',owner:it[3].id,backup:'',crit:'Faible',desc:'Wiki et documentation'},
    {id:'APP3',name:'SAP Finance',owner:headP.Finance.id,backup:headP.Achats.id,crit:'Critique',desc:'Comptabilité fournisseurs, paiements, grand livre'},
    {id:'APP4',name:'Salesforce CRM',owner:headP.Ventes.id,backup:'',crit:'Élevée',desc:'Clients, opportunités, devis'},
    {id:'APP5',name:'Active Directory',owner:it[2].id,backup:it[1].id,crit:'Critique',desc:'Annuaire, VPN et accès serveurs'},
    {id:'APP6',name:'GitLab',owner:it[4].id,backup:'',crit:'Élevée',desc:'Code source et pipelines'},
    {id:'APP7',name:'SIRH Paie',owner:'',backup:'',crit:'Critique',desc:'Paie et dossiers salariés (owner à identifier)'}
  ];
  const roles=[];const R=(app,role,priv,desc)=>roles.push({appId:app,role,priv:!!priv,desc:desc||''});
  R('APP1','jira-users');R('APP1','jira-developers');R('APP1','jira-servicedesk-agents');R('APP1','jira-project-admins',1,'Administration des projets');R('APP1','jira-administrators',1,'Administration globale Jira');
  R('APP2','confluence-users');R('APP2','space-admin',1);R('APP2','confluence-administrators',1);
  R('APP3','FI_DISPLAY');R('APP3','FI_GL_POST',0,'Passation d\'écritures');R('APP3','FI_AP_CREATE_VENDOR',0,'Création fournisseurs');R('APP3','FI_AP_PAY_APPROVE',0,'Validation des paiements');R('APP3','FI_PAY_RUN',0,'Lancement des paiements');R('APP3','SAP_ALL',1,'Profil tous droits');
  R('APP4','Read Only');R('APP4','Standard User');R('APP4','Sales Manager');R('APP4','Marketing User');R('APP4','System Administrator',1);
  R('APP5','Domain Users');R('APP5','VPN Users');R('APP5','Helpdesk');R('APP5','Server Operators',1);R('APP5','Domain Admins',1);
  R('APP6','Guest');R('APP6','Developer');R('APP6','Maintainer',1);R('APP6','Owner',1);
  R('APP7','Consultation');R('APP7','Gestionnaire paie');R('APP7','Administrateur paie',1);
  const RD={'jira-users':'Accès de base à Jira : consulter et commenter les tickets des projets autorisés.','jira-developers':'Créer, modifier et faire avancer les tickets ; lier le code aux tickets.','jira-servicedesk-agents':'Traiter les demandes du portail de support (licence agent).','jira-project-admins':'Administrer la configuration et les droits des projets Jira.','jira-administrators':'Administration globale de Jira : utilisateurs, schémas, applications. Rôle sensible.',
   'confluence-users':'Lire et éditer les espaces Confluence autorisés.','space-admin':'Administrer un espace : permissions, structure, suppression de pages.','confluence-administrators':'Administration globale de Confluence. Rôle sensible.',
   'FI_DISPLAY':'Consultation des écritures et des tiers, sans modification.','FI_GL_POST':'Saisie et comptabilisation d’écritures au grand livre.','FI_AP_CREATE_VENDOR':'Création et modification des fiches fournisseurs (dont coordonnées bancaires).','FI_AP_PAY_APPROVE':'Validation des paiements fournisseurs avant exécution.','FI_PAY_RUN':'Lancement des campagnes de paiement.','SAP_ALL':'Profil tous droits SAP : accès sans restriction. À réserver aux comptes d’urgence.',
   'Read Only':'Consultation des comptes, contacts et opportunités.','Standard User':'Gestion de ses propres comptes, contacts et opportunités.','Sales Manager':'Gestion de l’équipe commerciale : pipeline, prévisions, réaffectations.','Marketing User':'Gestion des campagnes et des leads marketing.','System Administrator':'Administration complète de Salesforce : configuration, données, utilisateurs. Rôle sensible.',
   'Domain Users':'Compte standard du domaine : session Windows et ressources partagées.','VPN Users':'Accès distant au réseau de l’entreprise par VPN.','Helpdesk':'Réinitialiser les mots de passe et déverrouiller les comptes.','Server Operators':'Administrer les serveurs (arrêt, sauvegarde, services). Rôle sensible.','Domain Admins':'Contrôle total de l’annuaire et de tous les postes et serveurs. Rôle le plus sensible.',
   'Guest':'Lecture des tickets et du wiki des projets GitLab.','Developer':'Pousser du code sur les branches non protégées, ouvrir des merge requests.','Maintainer':'Fusionner sur les branches protégées, gérer les pipelines et les secrets CI. Rôle sensible.','Owner':'Contrôle total du groupe GitLab, y compris la suppression et les membres. Rôle sensible.',
   'Consultation':'Lecture des dossiers salariés et des bulletins.','Gestionnaire paie':'Saisie des éléments variables et calcul de la paie.','Administrateur paie':'Paramétrage de la paie et modification des dossiers RH. Rôle sensible.'};
  roles.forEach(r=>{if(!r.desc&&RD[r.role])r.desc=RD[r.role];else if(RD[r.role]&&r.desc.length<30)r.desc=RD[r.role]});
  const sod=[
    {id:'SOD1',name:'Créer un fournisseur et valider son paiement',a:{appId:'APP3',role:'FI_AP_CREATE_VENDOR'},b:{appId:'APP3',role:'FI_AP_PAY_APPROVE'},sev:'crit'},
    {id:'SOD2',name:'Passer des écritures et lancer les paiements',a:{appId:'APP3',role:'FI_GL_POST'},b:{appId:'APP3',role:'FI_PAY_RUN'},sev:'high'},
    {id:'SOD3',name:'Administrer l\'annuaire et posséder le code source',a:{appId:'APP5',role:'Domain Admins'},b:{appId:'APP6',role:'Owner'},sev:'high'},
    {id:'SOD4',name:'Gérer la paie et modifier les dossiers RH',a:{appId:'APP7',role:'Gestionnaire paie'},b:{appId:'APP7',role:'Administrateur paie'},sev:'crit'}
  ];
  const accounts=[];let n=1;
  const ll=()=>{const x=r();return x<.12?iso(addDays(T,-(95+Math.floor(r()*200)))):x<.16?'':iso(addDays(T,-Math.floor(r()*40)))};
  const A=(app,p,login,roleList,extra)=>accounts.push(Object.assign({id:'A'+(n++),appId:app,login,name:p?p.name:'',email:p?p.email:'',matricule:p?p.id:'',roles:roleList,lastLogin:ll(),created:iso(addDays(T,-(200+Math.floor(r()*900)))),status:'Actif'},extra||{}));
  for(const p of people){
    A('APP5',p,p.login,['Domain Users'].concat(r()<.6?['VPN Users']:[]));
    A('APP2',p,p.email,['confluence-users']);
    if(p.dept==='IT'){A('APP1',p,p.login,['jira-users','jira-developers'].concat(r()<.25?['jira-project-admins']:[]));A('APP6',p,p.login,[r()<.3?'Maintainer':'Developer'])}
    if(p.dept==='Support')A('APP1',p,p.login,['jira-users','jira-servicedesk-agents']);
    if(p.dept==='Finance'||p.dept==='Achats'){const rl=['FI_DISPLAY'];if(p.dept==='Achats')rl.push('FI_AP_CREATE_VENDOR');if(p.dept==='Finance'){rl.push(pick(['FI_GL_POST','FI_AP_PAY_APPROVE','FI_PAY_RUN']))}A('APP3',p,p.login.toUpperCase().replace('.','_'),rl)}
    if(p.dept==='Ventes')A('APP4',p,p.email,[p.manager===dg.id?'Sales Manager':'Standard User']);
    if(p.dept==='Marketing')A('APP4',p,p.email,['Marketing User']);
    if(p.dept==='RH')A('APP7',p,p.login,['Gestionnaire paie']);
  }
  // cas particuliers
  const byId=id=>people.find(p=>p.id===id);
  A('APP5',byId(headP.IT.id),'adm_'+headP.IT.login,['Domain Admins']);
  A('APP5',it[2],'adm_'+it[2].login,['Domain Admins','Server Operators']);
  A('APP6',it[2],it[2].login+'_2',['Owner']);
  A('APP1',it[1],'admin',['jira-administrators'],{name:'',email:'',matricule:''});
  A('APP1',null,'svc_jira_backup',['jira-users','jira-administrators']);
  A('APP5',null,'test01',['Domain Users','VPN Users'],{created:iso(addDays(T,-400))});
  A('APP5',null,'svc_backup',['Domain Users','Server Operators']);
  A('APP3',null,'BATCH_FI',['FI_PAY_RUN','FI_GL_POST']);
  A('APP4',null,'integration@entreprise.fr',['System Administrator']);
  A('APP1',null,'k.dupuis',['jira-users','jira-developers'],{name:'Kevin Dupuis',email:'k.dupuis@prestataire.com'});
  A('APP6',null,'ext.ngomez',['Maintainer'],{name:'N. Gomez',email:'n.gomez@agence-web.com'});
  A('APP3',null,'M_LEBRUN',['FI_AP_PAY_APPROVE'],{name:'Martine Lebrun',email:'m.lebrun@entreprise.fr'});
  A('APP7',null,'stagiaire2024',['Consultation']);
  // SoD
  const fin=people.filter(p=>p.dept==='Finance'&&p.manager===headP.Finance.id);
  const a1=accounts.find(a=>a.appId==='APP3'&&a.matricule===fin[0].id);a1.roles=['FI_DISPLAY','FI_AP_CREATE_VENDOR','FI_AP_PAY_APPROVE'];
  const a2=accounts.find(a=>a.appId==='APP3'&&a.matricule===fin[1].id);a2.roles=['FI_DISPLAY','FI_GL_POST','FI_PAY_RUN'];
  const a3=accounts.find(a=>a.appId==='APP3'&&a.matricule===headP.Finance.id);a3.roles=['FI_DISPLAY','SAP_ALL'];
  const rh=accounts.find(a=>a.appId==='APP7'&&a.matricule===headP.RH.id);rh.roles=['Gestionnaire paie','Administrateur paie'];
  // droits excessifs : marketing avec SAP, mutation
  const mk1=people.find(p=>p.dept==='Marketing'&&p.manager===headP.Marketing.id);A('APP3',mk1,mk1.login.toUpperCase().replace('.','_'),['FI_DISPLAY','FI_GL_POST']);
  if(people[45]){A('APP3',people[45],people[45].login.toUpperCase().replace('.','_'),['FI_DISPLAY','FI_GL_POST'])}
  A('APP4',it[5],it[5].email,['System Administrator']);
  // comptes désactivés
  accounts.filter(a=>a.appId==='APP2').slice(0,2).forEach(a=>a.status='Désactivé');

  const st={version:1,people,apps,roles,sod,accounts,campaigns:[],remediation:[],audit:[],reminders:[],exceptions:[],imports:[],
    settings:{inactiveDays:90,dormantNever:true,maxRoles:4,justifyKeep:true,reminderBefore:3,escalateAfter:7,rssi:it[0].id,iamAdmin:it[1].id,
      privKeywords:'admin, administrator, sap_all, owner, root, superuser, domain admins, server operators, maintainer',
      genericPatterns:'admin, test, svc_, service, batch, integration, generic, shared, stagiaire, temp, bot, api_, root',orgName:'Entreprise'},
    savedAt:0};
  apps.forEach(a=>st.imports.push({id:uid('I'),ts:addDays(T,-25).getTime(),type:'accounts',appId:a.id,file:'extraction_'+a.name.toLowerCase().replace(/\s+/g,'_')+'.xlsx',rows:accounts.filter(x=>x.appId===a.id).length,by:it[1].id}));
  st.imports.push({id:uid('I'),ts:addDays(T,-24).getTime(),type:'hr',appId:'',file:'referentiel_rh.xlsx',rows:people.length,by:it[1].id});
  relink(st);
  // campagne clôturée (SAP) + campagne active (toutes apps)
  const old=createCampaign(st,{name:'Revue annuelle SAP Finance 2026',apps:['APP3'],mode:'owner',start:iso(addDays(T,-190)),due:iso(addDays(T,-160)),desc:'Revue réglementaire des accès financiers.'},it[1].id,addDays(T,-190).getTime());
  old.items.forEach((it2,k)=>{const s=it2.steps[0];s.decision=k%5===0?'revoke':'keep';s.comment=k%5===0?'Accès non justifié pour la fonction':'Conforme à la fonction';s.by=s.reviewer;s.at=addDays(T,-170+k%6).getTime();it2.done=true;it2.stage=1});
  closeCampaign(st,old,'revoke',it[1].id,addDays(T,-158).getTime());
  st.remediation.filter(x=>x.campaignId===old.id).forEach(x=>{x.status='Vérifié';x.doneAt=addDays(T,-150).getTime();x.ticket='CHG-'+(4100+Math.floor(r()*800))});
  old.closedAt=addDays(T,-158).getTime();
  const c=createCampaign(st,{name:'Revue semestrielle S2 2026',apps:apps.map(a=>a.id),mode:'two',start:iso(addDays(T,-22)),due:iso(addDays(T,-3)),desc:'Recertification de tous les accès : validation manager puis propriétaire d\'application.'},it[1].id,addDays(T,-22).getTime());
  const comments={keep:['Nécessaire pour la fonction','Conforme au poste','Utilisé quotidiennement','OK'],revoke:['N\'utilise plus cet outil','Changement de poste','Compte inconnu','Départ du collaborateur'],modify:['Retirer le rôle administrateur','Rôle trop large pour le besoin']};
  const reviewersLazy=new Set([headP.Ventes.id,headP.Marketing.id,headP.Achats.id]);
  c.items.forEach(item=>{
    const s0=item.steps[0];if(reviewersLazy.has(s0.reviewer))return;if(r()<.25)return;
    const fl=flagsFor(st,item.accId);let d='keep';
    if(fl.some(f=>f.type==='leaver'||f.type==='orphan'))d='revoke';else if(fl.some(f=>f.type==='priv'||f.type==='sod'))d=r()<.5?'modify':'keep';else if(r()<.08)d='revoke';
    s0.decision=d;s0.comment=pick(comments[d]);s0.by=s0.reviewer;s0.at=addDays(T,-(1+Math.floor(r()*18))).getTime();
    if(d==='modify'){const acc=st.accounts.find(a=>a.id===item.accId);s0.remove=acc.roles.filter(x=>isPriv(st,acc.appId,x)).slice(0,1)}
    item.stage=d==='revoke'?item.steps.length:1;
    if(item.steps[1]&&d!=='revoke'&&r()<.5){const s1=item.steps[1];s1.decision=d;s1.remove=s0.remove;s1.comment='Validé propriétaire';s1.by=s1.reviewer;s1.at=addDays(T,-Math.floor(r()*6)).getTime();item.stage=2}
  });
  c.items.forEach(it2=>{const steps=it2.steps;const last=steps[it2.stage-1];if(it2.stage>=steps.length||(last&&last.decision==='revoke'))it2.done=true});
  st.reminders.push({id:uid('R'),campaignId:c.id,to:headP.Ventes.id,level:'Rappel',ts:addDays(T,-6).getTime(),by:it[1].id});
  st.reminders.push({id:uid('R'),campaignId:c.id,to:headP.Marketing.id,level:'Rappel',ts:addDays(T,-6).getTime(),by:it[1].id});
  st.reminders.push({id:uid('R'),campaignId:c.id,to:headP.Ventes.id,level:'Relance 1',ts:addDays(T,-1).getTime(),by:it[1].id});
  st.exceptions.push({id:uid('X'),key:'generic|'+accounts.find(a=>a.login==='svc_backup').id,type:'generic',accId:accounts.find(a=>a.login==='svc_backup').id,just:'Compte de service de sauvegarde, mot de passe en coffre, owner : Admin systèmes',until:iso(addDays(T,180)),by:it[0].id,ts:addDays(T,-40).getTime()});
  st.audit=[];
  log(st,it[1].id,'Import','Référentiel RH ('+people.length+' personnes) et 7 extractions applicatives',addDays(T,-25).getTime());
  log(st,it[1].id,'Campagne','Création et lancement de « '+old.name+' »',addDays(T,-190).getTime());
  log(st,it[1].id,'Campagne','Clôture de « '+old.name+' »',addDays(T,-158).getTime());
  log(st,it[1].id,'Campagne','Création et lancement de « '+c.name+' » ('+c.items.length+' accès)',addDays(T,-22).getTime());
  c.items.forEach(it2=>it2.steps.forEach((s,k)=>{if(s.decision)st.audit.push({id:uid('L'),ts:s.at,actor:s.by,action:'Décision',detail:decLabel(s.decision)+' — '+accLabel(st,it2.accId)+(s.comment?' — « '+s.comment+' »':''),campaignId:c.id})}));
  log(st,it[1].id,'Relance','Relance 1 envoyée à '+headP.Ventes.name,addDays(T,-1).getTime());
  st.audit.sort((a,b)=>a.ts-b.ts);
  const aud=people.find(p=>p.dept==='Juridique'&&p.manager===headP.Juridique.id)||people[people.length-1];aud.title='Auditeur interne';
  st.team=[{pid:it[0].id,role:'admin'},{pid:it[1].id,role:'admin'},{pid:it[2].id,role:'admin'},{pid:aud.id,role:'auditor'}];
  st.assign={APP1:[it[1].id],APP2:[it[1].id],APP3:[it[0].id],APP4:[it[1].id],APP5:[it[2].id],APP6:[it[2].id]};
  // attestations : réviseurs ayant tout décidé
  const att=(c,ts)=>{c.attest=c.attest||{};const rv={};c.items.forEach(x=>x.steps.forEach((s2,k)=>{const r2=rv[s2.reviewer]=rv[s2.reviewer]||{n:0,p:0};r2.n++;if(!s2.decision&&!x.done&&x.stage===k)r2.p++;if(!s2.decision&&!x.done&&x.stage<k)r2.p++}));Object.keys(rv).forEach(pid=>{if(!rv[pid].p&&rv[pid].n)c.attest[pid]={ts,sample:true}})};
  att(old,addDays(T,-159).getTime());att(c,addDays(T,-2).getTime());
  st._flags=null;
  return st;
}

/* ---------- moteur ---------- */
function log(st,actor,action,detail,ts,campaignId){st.audit.push({id:uid('L'),ts:ts||Date.now(),actor:actor||'',action,detail,campaignId:campaignId||''})}
function decLabel(d){return {keep:'Maintenir',revoke:'Révoquer',modify:'Modifier'}[d]||'En attente'}
function person(st,id){return st._pi?st._pi[id]:st.people.find(p=>p.id===id)}
function app(st,id){return st.apps.find(a=>a.id===id)}
function acc(st,id){return st._ai?st._ai[id]:st.accounts.find(a=>a.id===id)}
function accLabel(st,id){const a=acc(st,id);if(!a)return id;const p=person(st,a.personId);const ap=app(st,a.appId);return (p?p.name:a.name||a.login)+' / '+(ap?ap.name:'?')+' ('+a.login+')'}
function list(s){return String(s||'').split(/[,;\n]/).map(x=>norm(x)).filter(Boolean)}
function index(st){st._pi={};st.people.forEach(p=>st._pi[p.id]=p);st._ai={};st.accounts.forEach(a=>st._ai[a.id]=a);st._flags=null}
function relink(st){
  index(st);const byEmail={},byLogin={},byName={},byMat={};
  st.people.forEach(p=>{if(p.email)byEmail[norm(p.email)]=p.id;if(p.login)byLogin[norm(p.login)]=p.id;byName[norm(p.name)]=p.id;byMat[norm(p.id)]=p.id;if(p.email)byLogin[norm(p.email.split('@')[0])]=p.id});
  st.accounts.forEach(a=>{
    let pid='',how='';
    if(a.matricule&&byMat[norm(a.matricule)]){pid=byMat[norm(a.matricule)];how='matricule'}
    else if(a.email&&byEmail[norm(a.email)]){pid=byEmail[norm(a.email)];how='email'}
    else{const l=norm(a.login).replace(/_/g,'.');const l2=l.replace(/@.*$/,'');if(byLogin[l]){pid=byLogin[l];how='login'}else if(byLogin[l2]){pid=byLogin[l2];how='login'}else if(byEmail[l]){pid=byEmail[l];how='email'}else if(a.name&&byName[norm(a.name)]){pid=byName[norm(a.name)];how='nom'}}
    if(a.manualPerson){pid=a.manualPerson;how='manuel'}
    a.personId=pid;a.matchBy=how;
  });
  index(st);
}
function isPriv(st,appId,role){const r=st.roles.find(x=>x.appId===appId&&norm(x.role)===norm(role));if(r)return r.priv;const kw=list(st.settings.privKeywords);const n=norm(role);return kw.some(k=>n.includes(k))}
function isGeneric(st,a){const pats=list(st.settings.genericPatterns);const l=norm(a.login);return pats.some(p=>l===p||l.startsWith(p)||l.includes(p.replace(/_$/,'')+'_')||(p.length>3&&l.includes(p)))}
const FTYPES={
  leaver:{label:'Départ (compte actif)',sev:'crit',w:10,help:'Le titulaire est sorti du référentiel RH mais le compte est toujours actif.'},
  orphan:{label:'Compte orphelin',sev:'high',w:7,help:'Aucun titulaire identifié dans le référentiel RH.'},
  sod:{label:'Conflit SoD',sev:'crit',w:9,help:'La personne cumule deux droits incompatibles.'},
  generic:{label:'Compte générique / technique',sev:'med',w:4,help:'Compte partagé, de service ou de test : il faut un responsable nommé.'},
  priv:{label:'Privilège élevé',sev:'high',w:5,help:'Rôle d\'administration ou tous droits.'},
  inactive:{label:'Compte inactif',sev:'med',w:3,help:'Pas de connexion depuis le seuil défini (ou jamais).'},
  excess:{label:'Droits excessifs',sev:'med',w:4,help:'Rôles inhabituels pour le département ou nombre de rôles au-delà du seuil.'},
  dup:{label:'Comptes multiples',sev:'low',w:2,help:'La personne a plusieurs comptes sur la même application.'},
  contract:{label:'Contrat expiré',sev:'high',w:7,help:'Personne externe dont la date de fin est dépassée.'},
  mobility:{label:'Mobilité interne',sev:'med',w:3,help:'Changement de poste récent : vérifier les droits hérités.'}
};
function computeFlags(st){
  if(st._flags)return st._flags;index(st);
  const S=st.settings,F={},add=(a,type,detail)=>{const k=type+'|'+a.id;const ex=st.exceptions.find(x=>x.key===k&&(!x.until||x.until>=iso(today())));(F[a.id]=F[a.id]||[]).push({type,detail:detail||'',accId:a.id,appId:a.appId,personId:a.personId,excepted:ex||null,key:k})};
  // peer stats: role frequency per app+dept
  const freq={},deptCount={};
  st.accounts.forEach(a=>{const p=person(st,a.personId);if(!p)return;const k=a.appId+'|'+p.dept;deptCount[k]=(deptCount[k]||0)+1;a.roles.forEach(r=>{const kk=k+'|'+norm(r);freq[kk]=(freq[kk]||0)+1})});
  const appDept={};st.accounts.forEach(a=>{const p=person(st,a.personId);if(p){appDept[a.appId]=appDept[a.appId]||{};appDept[a.appId][p.dept]=(appDept[a.appId][p.dept]||0)+1}});
  const perPersonApp={};
  for(const a of st.accounts){
    if(a.status==='Désactivé')continue;
    const p=person(st,a.personId);const gen=isGeneric(st,a);
    if(!p){ if(gen)add(a,'generic','Login « '+a.login+' »'); else add(a,'orphan',a.name?'Nom fourni : '+a.name:'Aucune correspondance RH') }
    else{
      if(gen)add(a,'generic','Compte nominatif suspect « '+a.login+' »');
      if(p.status==='Sorti')add(a,'leaver','Sorti le '+fmtD(p.endDate));
      else if(p.endDate&&p.endDate<iso(today()))add(a,'contract','Fin de contrat le '+fmtD(p.endDate));
      if(p.mobility)add(a,'mobility',p.mobility);
      const k=a.personId+'|'+a.appId;(perPersonApp[k]=perPersonApp[k]||[]).push(a);
      // excess: rare roles in dept, or too many roles, or app rarely used by dept
      const dk=a.appId+'|'+p.dept,tot=deptCount[dk]||1;
      const rare=a.roles.filter(r=>tot>=3&&(freq[dk+'|'+norm(r)]||0)/tot<.2);
      const deptsOnApp=appDept[a.appId]||{};const total=Object.values(deptsOnApp).reduce((x,y)=>x+y,0);
      if(a.roles.length>S.maxRoles)add(a,'excess',a.roles.length+' rôles (seuil '+S.maxRoles+')');
      else if(rare.length)add(a,'excess','Rôle rare pour '+p.dept+' : '+rare.join(', '));
      else if(total>=10&&(deptsOnApp[p.dept]||0)<=1&&!['Direction','IT'].includes(p.dept))add(a,'excess','Seul membre du département '+p.dept+' sur cette application');
    }
    const pr=a.roles.filter(r=>isPriv(st,a.appId,r));if(pr.length)add(a,'priv',pr.join(', '));
    const d=daysSince(a.lastLogin);if(a.lastLogin?d>S.inactiveDays:S.dormantNever)add(a,'inactive',a.lastLogin?'Dernière connexion il y a '+d+' j':'Jamais connecté');
  }
  for(const k in perPersonApp){const l=perPersonApp[k];if(l.length>1)l.forEach(a=>add(a,'dup',l.length+' comptes : '+l.map(x=>x.login).join(', ')))}
  // SoD across apps by person (or by account if orphan)
  const holder={};st.accounts.forEach(a=>{if(a.status==='Désactivé')return;const key=a.personId||('acc:'+a.id);a.roles.forEach(r=>{(holder[key]=holder[key]||[]).push({appId:a.appId,role:norm(r),acc:a})})});
  for(const rule of st.sod){for(const key in holder){const h=holder[key];const A=h.filter(x=>x.appId===rule.a.appId&&x.role===norm(rule.a.role)),B=h.filter(x=>x.appId===rule.b.appId&&x.role===norm(rule.b.role));if(A.length&&B.length){const accs=new Set([...A,...B].map(x=>x.acc));accs.forEach(a=>add(a,'sod',rule.name+' ('+rule.a.role+' + '+rule.b.role+')'))}}}
  st._flags=F;return F;
}
function flagsFor(st,accId,withExcepted){const l=(computeFlags(st)[accId]||[]);return withExcepted?l:l.filter(f=>!f.excepted)}
function allFindings(st){const F=computeFlags(st),out=[];for(const k in F)F[k].forEach(f=>out.push(f));return out}
function risk(st,accId){return flagsFor(st,accId).reduce((s,f)=>s+FTYPES[f.type].w,0)}
function fmtD(s){if(!s)return '—';const d=typeof s==='number'?new Date(s):new Date(s+'T00:00:00');if(isNaN(d))return '—';return d.toLocaleDateString('fr-FR',{day:'2-digit',month:'2-digit',year:'numeric'})}

/* ---------- campagnes ---------- */
function delegOf(st,r){const p=person(st,r);if(p&&p.delegate&&(!p.absentUntil||p.absentUntil>=iso(today()))){const d=person(st,p.delegate);if(d&&d.status!=='Sorti')return d.id}return r}
function reviewerFor(st,a,kind){return delegOf(st,reviewerFor0(st,a,kind))}
function reviewerFor0(st,a,kind){
  const ap=app(st,a.appId);const p=person(st,a.personId);
  if(kind==='manager'){if(p&&p.manager&&person(st,p.manager)&&person(st,p.manager).status!=='Sorti')return p.manager;return ap&&ap.owner?ap.owner:st.settings.iamAdmin}
  if(ap&&ap.owner&&person(st,ap.owner)&&person(st,ap.owner).status!=='Sorti')return ap.owner;if(ap&&ap.backup)return ap.backup;return st.settings.iamAdmin;
}
/* Personne ne revoit ses propres accès : on passe au suppléant de l'application, puis à l'admin IAM, puis au RSSI */
function notSelf(st,a,rid){if(!rid||rid!==a.personId)return rid;const ap=app(st,a.appId);const ok=x=>x&&x!==a.personId&&person(st,x)&&person(st,x).status!=='Sorti';
  for(const x of [ap&&ap.backup,ap&&ap.owner,st.settings.iamAdmin,st.settings.rssi]){const y=x&&delegOf(st,x);if(ok(y))return y;if(ok(x))return x}return rid}
function createCampaign(st,o,actor,ts){
  const c={id:uid('C'),name:o.name,desc:o.desc||'',apps:o.apps,mode:o.mode,start:o.start,due:o.due,status:'active',createdAt:ts||Date.now(),createdBy:actor,filter:o.filter||'all',items:[]};
  const flags=computeFlags(st);
  st.accounts.filter(a=>o.apps.includes(a.appId)&&a.status!=='Désactivé').forEach(a=>{
    if(o.filter==='risky'&&!flagsFor(st,a.id).length)return;
    if(o.filter==='priv'&&!a.roles.some(r=>isPriv(st,a.appId,r)))return;
    const kinds=o.mode==='two'?['manager','owner']:[o.mode];
    const steps=kinds.map(k=>({kind:k,reviewer:notSelf(st,a,reviewerFor(st,a,k)),decision:'',comment:'',remove:[],by:'',at:0}));
    if(steps.length===2&&steps[0].reviewer===steps[1].reviewer)steps.pop();
    c.items.push({id:uid('T'),accId:a.id,appId:a.appId,personId:a.personId,login:a.login,roles:a.roles.slice(),flags:flagsFor(st,a.id).map(f=>f.type),steps,stage:0,done:false});
  });
  st.campaigns.push(c);return c;
}
function curStep(item){return item.done?null:item.steps[item.stage]}
function finalDecision(item){let d='';for(const s of item.steps){if(s.decision){d=s.decision;if(d==='revoke')break}}return item.done?d:(item.steps.some(s=>s.decision==='revoke')?'revoke':'')}
function decide(st,c,item,dec,comment,remove,actor){
  const s=curStep(item);if(!s)return;
  s.decision=dec;s.comment=comment||'';s.remove=remove||[];s.by=actor;s.at=Date.now();
  if(dec==='revoke'||item.stage>=item.steps.length-1){item.done=true;item.stage=item.steps.length}else item.stage++;
  log(st,actor,'Décision',decLabel(dec)+(remove&&remove.length?' ('+remove.join(', ')+')':'')+' — '+accLabel(st,item.accId)+(comment?' — « '+comment+' »':''),0,c.id);
}
function undo(st,c,item,actor){
  // revient à la dernière étape décidée
  let k=item.steps.length-1;while(k>=0&&!item.steps[k].decision)k--;if(k<0)return;
  const s=item.steps[k];log(st,actor,'Annulation','Décision « '+decLabel(s.decision)+' » annulée — '+accLabel(st,item.accId),0,c.id);
  s.decision='';s.comment='';s.remove=[];s.by='';s.at=0;item.stage=k;item.done=false;
}
function closeCampaign(st,c,pendingPolicy,actor,ts){
  c.items.forEach(it=>{if(!it.done){const s=curStep(it);if(pendingPolicy==='revoke'){s.decision='revoke';s.comment='Révocation automatique : non revu à la clôture';s.by='system';s.at=ts||Date.now()}else{s.decision='';it.unreviewed=true}it.done=true;it.stage=it.steps.length}});
  c.items.forEach(it=>{const d=finalDecision(it);if(d==='revoke'||d==='modify'){const last=[...it.steps].reverse().find(s=>s.decision===d);const ap=app(st,it.appId);
    st.remediation.push({id:uid('M'),campaignId:c.id,itemId:it.id,accId:it.accId,appId:it.appId,login:it.login,action:d,roles:d==='modify'?(last.remove||[]):it.roles,status:'À faire',assignee:ap&&ap.owner||'',due:iso(addDays(ts||Date.now(),d==='revoke'?7:15)),ticket:'',createdAt:ts||Date.now(),source:'Campagne'})}});
  c.status='closed';c.closedAt=ts||Date.now();c.closedBy=actor;c.pendingPolicy=pendingPolicy;
  log(st,actor,'Campagne','Clôture de « '+c.name+' »',ts,c.id);
}
function stats(c){const s={total:c.items.length,keep:0,modify:0,revoke:0,pending:0,unrev:0,inprog:0};c.items.forEach(it=>{if(it.unreviewed){s.unrev++;return}if(!it.done){s.pending++;if(it.stage>0)s.inprog++;return}s[finalDecision(it)||'keep']++});s.done=s.total-s.pending;s.pct=s.total?Math.round(s.done/s.total*100):0;return s}

return {DAY,today,iso,addDays,parseDate,daysSince,norm,uid,sample,relink,index,computeFlags,flagsFor,allFindings,risk,FTYPES,isPriv,isGeneric,person,app,acc,accLabel,decLabel,log,createCampaign,curStep,finalDecision,decide,undo,closeCampaign,stats,fmtD,reviewerFor,delegOf};
})();
