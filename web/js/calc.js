/* Terralis · calculs de faisabilité et de bilan promoteur.
   Fichier partagé par le site (window.TerralisCalc) et les tests Node (globalThis.TerralisCalc).
   Les valeurs de H0 sont des hypothèses de DÉMONSTRATION, non sourcées. */
(function(g){
const fmt=(n,d=0)=>Number.isFinite(n)?n.toLocaleString('fr-BE',{maximumFractionDigits:d,minimumFractionDigits:d}):'–';
const eur=n=>Number.isFinite(n)?fmt(Math.round(n))+' €':'–';
const m2=n=>fmt(n)+' m²';
const pct=n=>fmt(n*100)+' %';
const H0={
 maisonSBP:140,maisonLotMin:400,maisonFacade:9,coutMaison:1400,prixMaison:3100,ratioHabMaison:.88,
 empriseB:.35,niveauxB:3,ratioHabB:.82,surfAppart:85,parkRatio:1,coutAppart:1550,prixAppart:3800,coutPark:20000,prixPark:25000,
 lotMin:450,voirie:.12,coutVoirie:120,viabLot:15000,prixLot:190,
 nivExist:2,coutReno:1300,prixReno:2600,surfLogReno:75,coutDemo:80,
 hon:.08,etudes:.015,assur:.01,impr:.04,admin:.01,comm:.03,taux:.055,duree:24,tirage:.5,
 droits:.125,fraisActe:.015,tva:.21,
 margeCA:.15,margeCout:.18,roe:.40,fondsPropres:.25,margeAbs:300000
};
const HL={maisonSBP:['Surface de plancher par maison','m²'],maisonLotMin:['Terrain minimum par maison','m²'],maisonFacade:['Largeur de façade par maison','m'],coutMaison:['Coût construction maison (HTVA)','€/m²'],prixMaison:['Prix de vente maison neuve (TVAC)','€/m² hab.'],ratioHabMaison:['Habitable / plancher maison','ratio'],
 empriseB:['Emprise au sol de l\'immeuble','part parcelle'],niveauxB:['Nombre de niveaux','niv.'],ratioHabB:['Habitable / plancher','ratio'],surfAppart:['Surface moyenne par appartement','m²'],parkRatio:['Places de parking par logement','pl.'],coutAppart:['Coût construction appartements (HTVA)','€/m²'],prixAppart:['Prix de vente appartement neuf (TVAC)','€/m² hab.'],coutPark:['Coût place souterraine (HTVA)','€'],prixPark:['Prix de vente place (TVAC)','€'],
 lotMin:['Surface par lot à bâtir','m²'],voirie:['Part réservée à la voirie','part'],coutVoirie:['Coût de voirie (HTVA)','€/m²'],viabLot:['Viabilisation par lot (HTVA)','€'],prixLot:['Prix de vente terrain à bâtir','€/m²'],
 nivExist:['Niveaux du bâti existant','niv.'],coutReno:['Coût rénovation lourde (HTVA)','€/m²'],prixReno:['Prix de vente logement rénové','€/m² hab.'],surfLogReno:['Surface par logement rénové','m²'],coutDemo:['Coût de démolition','€/m² plancher'],
 hon:['Honoraires (architecte, ingénieurs)','% constr.'],etudes:['Études (sol, PEB, sécurité)','% constr.'],assur:['Assurances','% constr.'],impr:['Imprévus','% constr.'],admin:['Taxes et charges d\'urbanisme','% constr.'],comm:['Commercialisation','% CA'],taux:['Taux de financement','%/an'],duree:['Durée de l\'opération','mois'],tirage:['Encours moyen des coûts','part'],
 droits:['Droits d\'enregistrement sur le terrain','%'],fraisActe:['Frais d\'acte et divers','%'],tva:['TVA sur ventes neuves','%'],
 margeCA:['Marge cible sur chiffre d\'affaires','%'],margeCout:['Marge cible sur coût de revient','%'],roe:['Rentabilité cible des fonds propres','%'],fondsPropres:['Part de fonds propres','%'],margeAbs:['Marge cible en montant','€']};
const PCT=new Set(['empriseB','voirie','tirage','hon','etudes','assur','impr','admin','comm','taux','droits','fraisActe','tva','margeCA','margeCout','roe','fondsPropres']);
function scenarios(p,h=H0){
 const Ah=p.A*(p.hab||0), demoSBP=p.built*h.nivExist, out={};
 // A maisons
 {const byFront=p.front>0?Math.floor(p.front/h.maisonFacade):0, byArea=Math.floor(Ah/h.maisonLotMin), byRoad=Math.floor(Ah*(1-h.voirie)/h.maisonLotMin);
  let n,road=false; if(byFront>=byArea){n=byArea}else if(byRoad>byFront&&Ah>2500){n=byRoad;road=true}else n=byFront;
  const sbp=n*h.maisonSBP, shab=sbp*h.ratioHabMaison, roadA=road?Ah*h.voirie:0;
  out.A={nom:'Maisons',n,unit:'maisons',sbp,shab,lotM2:n?Math.round((Ah-roadA)/n):0,road,roadA,
   caTTC:shab*h.prixMaison,ca:shab*h.prixMaison/(1+h.tva),constr:sbp*h.coutMaison+n*h.viabLot+roadA*h.coutVoirie,demo:demoSBP*h.coutDemo,
   notes:[road?`Voirie interne d'environ ${m2(roadA)} (${pct(h.voirie)} de la partie habitat)`:`Accès direct par la façade estimée de ${p.front} m`,`${n} lots d'environ ${m2(n?Math.round((Ah-roadA)/n):0)}`],fisc:'Vente sous TVA (bâtiment neuf et terrain attenant)'};}
 // B appartements
 {const emp=Ah*h.empriseB, sbp=emp*h.niveauxB, shab=sbp*h.ratioHabB, n=Math.floor(shab/h.surfAppart), pk=Math.round(n*h.parkRatio);
  out.B={nom:'Immeuble à appartements',n,unit:'appartements',sbp,shab,emp,pk,caTTC:shab*h.prixAppart+pk*h.prixPark,ca:(shab*h.prixAppart+pk*h.prixPark)/(1+h.tva),constr:sbp*h.coutAppart+pk*h.coutPark,demo:demoSBP*h.coutDemo,
   notes:[`Emprise ${m2(emp)} sur ${h.niveauxB} niveaux`,`${pk} places de parking`],fisc:'Vente sous TVA (bâtiment neuf)'};}
 // C lots
 {const byFront=p.front>0?Math.floor(p.front/(h.lotMin/30)):0, byRoad=Math.floor(Ah*(1-h.voirie)/h.lotMin), byArea=Math.floor(Ah/h.lotMin);
  let n,road=false; if(byFront>=byArea){n=byArea}else if(byRoad>byFront&&Ah>2500){n=byRoad;road=true}else n=byFront;
  const roadA=road?Ah*h.voirie:0, lotA=n?(Ah-roadA)/n:0;
  out.C={nom:'Division en lots à bâtir',n,unit:'lots',sbp:0,shab:0,lotM2:Math.round(lotA),road,roadA,caTTC:n*lotA*h.prixLot,ca:n*lotA*h.prixLot,constr:n*h.viabLot+roadA*h.coutVoirie,demo:demoSBP*h.coutDemo,
   notes:[`${n} lots d'environ ${m2(Math.round(lotA))}`,road?`Voirie interne d'environ ${m2(roadA)}`:'Lots desservis par la voirie existante (hypothèse : 30 m de profondeur)'],fisc:'Terrains vendus sans TVA, droits d\'enregistrement à charge des acquéreurs'};}
 // Motifs « sans objet » chiffrés (n'altèrent pas les calculs)
 const ahTxt=`${m2(Math.round(Ah))} en zone d'habitat`;
 if(!out.A.n)out.A.na=Ah<h.maisonLotMin?`Sans objet : ${ahTxt}, minimum ${m2(h.maisonLotMin)} par maison selon vos ratios`:`Sans objet : aucune façade à rue détectée et ${ahTxt}, sous le seuil de 2 500 m² retenu pour une voirie interne`;
 if(!out.B.n)out.B.na=`Sans objet : ${ahTxt}, surface habitable possible de ${m2(Math.round(out.B.shab))}, inférieure à un appartement de ${m2(h.surfAppart)} selon vos ratios`;
 if(!out.C.n)out.C.na=Ah<h.lotMin?`Sans objet : ${ahTxt}, minimum ${m2(h.lotMin)} par lot selon vos ratios`:`Sans objet : aucune façade à rue détectée et ${ahTxt}, sous le seuil de 2 500 m² retenu pour une voirie interne`;
 // D transformation
 {if(p.built>20){const sbp=demoSBP, shab=sbp*.8, n=Math.max(1,Math.floor(shab/h.surfLogReno));
   out.D={nom:'Transformation du bâti existant',n,unit:'logements',sbp,shab,caTTC:shab*h.prixReno,ca:shab*h.prixReno,constr:sbp*h.coutReno,demo:0,
    notes:[`Bâti existant estimé à ${m2(p.built)} au sol sur ${h.nivExist} niveaux (hypothèse)`],fisc:'Régime à vérifier : droits d\'enregistrement, ou TVA si la rénovation est assimilée à du neuf'};}
  else out.D={nom:'Transformation du bâti existant',n:0,na:p.built>0?`Sans objet : bâti cadastral de ${m2(Math.round(p.built))} seulement (part bâtie ${pct(p.built/p.A)}), sous le seuil de 20 m²`:'Sans objet : aucun bâtiment (part bâtie 0 %)'};}
 return out;
}
function bilan(sc,method,h=H0,dC=0,dP=0,margeOverride=null){
 if(!sc||!sc.n)return null;
 const ca=sc.ca*(1+dP), constr=(sc.constr+sc.demo)*(1+dC);
 const fees={hon:constr*h.hon,etudes:constr*h.etudes,assur:constr*h.assur,impr:constr*h.impr,admin:constr*h.admin,comm:ca*h.comm};
 const sub=constr+Object.values(fees).reduce((a,b)=>a+b,0);
 const fin=sub*h.taux*(h.duree/12)*h.tirage;
 const C=sub+fin, kd=1+h.droits+h.fraisActe, kf=1+h.taux*(h.duree/12);
 const m=margeOverride;
 let L,margeTxt;
 if(method==='ca'){const mm=m??h.margeCA;L=(ca*(1-mm)-C)/(kd*kf);margeTxt=`Marge ${pct(mm)} du CA`;}
 else if(method==='cout'){const mm=m??h.margeCout;L=(ca/(1+mm)-C)/(kd*kf);margeTxt=`Marge ${pct(mm)} du coût de revient`;}
 else if(method==='roe'){const mm=m??h.roe;const k=mm*h.fondsPropres;L=(ca/(1+k)-C)/(kd*kf);margeTxt=`Rentabilité ${pct(mm)} sur ${pct(h.fondsPropres)} de fonds propres`;}
 else {const M=h.margeAbs;L=(ca-M-C)/(kd*kf);margeTxt=`Marge de ${eur(M)}`;}
 const acq=Math.max(L,0)*(kd-1), finL=Math.max(L,0)*kd*(kf-1), PR=C+Math.max(L,0)*kd*kf, marge=ca-PR;
 return {ca,constr,fees,fin,C,L,acq,finL,PR,marge,margeTxt,kd,kf};
}
const METHODS={ca:'Marge sur chiffre d\'affaires',cout:'Marge sur coût de revient',roe:'Rentabilité des fonds propres',res:'Résiduelle (marge en montant)'};

function formulaTxt(m){const base='C = construction + frais (honoraires, études, assurances, taxes, imprévus, commercialisation) + frais financiers\nk = (1 + droits + frais d\'acte) × (1 + taux × durée)\n';
 return base+({ca:'Prix vendeur max = (CA × (1 − marge CA) − C) / k',cout:'Prix vendeur max = (CA / (1 + marge coût) − C) / k',roe:'Prix vendeur max = (CA / (1 + rentabilité × part fonds propres) − C) / k',res:'Prix vendeur max = (CA − marge en € − C) / k'})[m];}

g.TerralisCalc={H0,HL,PCT,scenarios,bilan,METHODS,formulaTxt,fmt,eur,m2,pct};
})(typeof window!=='undefined'?window:globalThis);
