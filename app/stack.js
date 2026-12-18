/* stack.js — sur petit écran, recopie l'en-tête de colonne dans chaque cellule des tableaux empilés (.stack).
   Fichier séparé (et non script intégré à la page) pour permettre une politique de sécurité (CSP) stricte. */
new MutationObserver(()=>{for(const c of document.querySelectorAll('.stack td:not([data-l])')){let i=0,p=c;while(p=p.previousElementSibling)i+=p.colSpan;c.dataset.l=c.closest('table').rows[0].cells[i]?.textContent||''}}).observe(document,{childList:true,subtree:true});
