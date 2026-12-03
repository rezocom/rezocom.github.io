/**
 * PACHINKO — animation de la bille (aucune décision de gain ici).
 *
 * Le serveur choisit la case gagnante. Ce fichier cherche une chute de bille
 * "naturelle" (vraie physique, clous, rebonds) qui finit dans cette case, puis la rejoue à l'écran.
 *
 * Utilisation :
 *   const jeu = Pachinko.creer(document.getElementById('plateau'), [5,10,20,50,100,50,20,10,5]);
 *   jeu.dessiner();                 // plateau au repos
 *   await jeu.lancer(4);            // anime la bille jusqu'à la case n°4 (0 = la plus à gauche)
 *   jeu.surligner(4);               // met la case en évidence
 */
(function (global) {
  const W = 360, H = 480;                 // dimensions logiques du plateau
  const R_BILLE = 8, R_CLOU = 4;
  const GRAVITE = 0.18, REBOND = 0.5, VITESSE_MAX = 8;
  const HAUT_CASES = H - 70;              // haut des séparateurs de cases

  // Générateur aléatoire reproductible (même graine = même chute)
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Clous en quinconce, rangés par ligne pour accélérer les collisions
  function construireClous(nbCases) {
    const lignes = [];
    for (let l = 0; l < 9; l++) {
      const y = 90 + l * 30;
      const ligne = [];
      if (l % 2 === 0) for (let k = 0; k < 10; k++) ligne.push({ x: 18 + 36 * k, y: y });
      else for (let k = 1; k < 10; k++) ligne.push({ x: 36 * k, y: y });
      lignes.push(ligne);
    }
    // Têtes des séparateurs : se comportent comme des clous
    const largeur = W / nbCases;
    const tetes = [];
    for (let k = 1; k < nbCases; k++) tetes.push({ x: k * largeur, y: HAUT_CASES });
    lignes.push(tetes);
    return lignes;
  }

  /**
   * Simule une chute. Retourne { caseFinale, trajet } (trajet seulement si enregistrer = true).
   * guidage : petite force vers la case visée (secours, rarement utilisé).
   */
  function simuler(graine, nbCases, clous, enregistrer, guidage) {
    const alea = mulberry32(graine);
    const largeur = W / nbCases;
    const b = { x: W / 2 + (alea() - 0.5) * 60, y: 28, vx: (alea() - 0.5) * 1.6, vy: 0 };
    let caseBille = -1;
    const trajet = enregistrer ? [] : null;

    for (let pas = 0; pas < 3000; pas++) {
      b.vy += GRAVITE;
      if (guidage != null && b.y > 150 && caseBille < 0) {
        const cible = (guidage + 0.5) * largeur;
        b.vx += Math.sign(cible - b.x) * 0.035;
      }
      const v = Math.hypot(b.vx, b.vy);
      if (v > VITESSE_MAX) { b.vx *= VITESSE_MAX / v; b.vy *= VITESSE_MAX / v; }
      b.x += b.vx; b.y += b.vy;

      // Murs
      if (b.x < R_BILLE) { b.x = R_BILLE; b.vx = Math.abs(b.vx) * 0.6; }
      if (b.x > W - R_BILLE) { b.x = W - R_BILLE; b.vx = -Math.abs(b.vx) * 0.6; }

      // Clous (on ne teste que les lignes proches)
      for (const ligne of clous) {
        if (Math.abs(ligne[0].y - b.y) > R_BILLE + R_CLOU) continue;
        for (const c of ligne) {
          const dx = b.x - c.x, dy = b.y - c.y;
          const d = Math.hypot(dx, dy), min = R_BILLE + R_CLOU;
          if (d < min && d > 0) {
            const nx = dx / d, ny = dy / d;
            b.x = c.x + nx * min; b.y = c.y + ny * min;
            const vn = b.vx * nx + b.vy * ny;
            if (vn < 0) {
              b.vx -= (1 + REBOND) * vn * nx;
              b.vy -= (1 + REBOND) * vn * ny;
              b.vx += (alea() - 0.5) * 0.5; // un peu de hasard à chaque clou
            }
          }
        }
      }

      // Entrée dans une case : la bille ne peut plus en sortir
      if (b.y > HAUT_CASES && caseBille < 0) caseBille = Math.max(0, Math.min(nbCases - 1, Math.floor(b.x / largeur)));
      if (caseBille >= 0) {
        const g = caseBille * largeur + R_BILLE + 1, d = (caseBille + 1) * largeur - R_BILLE - 1;
        if (b.x < g) { b.x = g; b.vx = Math.abs(b.vx) * 0.4; }
        if (b.x > d) { b.x = d; b.vx = -Math.abs(b.vx) * 0.4; }
      }

      if (enregistrer) trajet.push(b.x, b.y);

      // Arrivée au fond
      if (b.y >= H - R_BILLE - 4) {
        if (enregistrer) trajet.push(b.x, H - R_BILLE - 4);
        return { caseFinale: caseBille, trajet: trajet, pas: pas };
      }
    }
    return { caseFinale: -1, trajet: trajet, pas: 3000 }; // bille coincée : chute rejetée
  }

  /** Trouve une chute naturelle qui finit dans la case voulue. */
  function trouverChute(caseCible, nbCases, clous) {
    const depart = Math.floor(Math.random() * 1e9);
    for (let i = 0; i < 5000; i++) {
      const r = simuler(depart + i, nbCases, clous, false, null);
      if (r.caseFinale === caseCible && r.pas < 900) // chute ni coincée ni trop longue
        return simuler(depart + i, nbCases, clous, true, null).trajet;
    }
    // Secours : chute légèrement guidée
    for (let i = 0; i < 2000; i++) {
      const r = simuler(depart + i, nbCases, clous, false, caseCible);
      if (r.caseFinale === caseCible) return simuler(depart + i, nbCases, clous, true, caseCible).trajet;
    }
    return null;
  }

  function creer(canvas, cases) {
    const ctx = canvas.getContext('2d');
    const clous = construireClous(cases.length);
    const largeur = W / cases.length;
    const max = Math.max.apply(null, cases);
    let surlignee = -1;

    function adapterTaille() {
      const dpr = window.devicePixelRatio || 1;
      const l = canvas.clientWidth || W;
      canvas.width = Math.round(l * dpr);
      canvas.height = Math.round(l * H / W * dpr);
      ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
    }

    function dessiner(bille) {
      adapterTaille();
      const fond = ctx.createLinearGradient(0, 0, 0, H);
      fond.addColorStop(0, '#2a1b4d'); fond.addColorStop(1, '#140b2b');
      ctx.fillStyle = fond; ctx.fillRect(0, 0, W, H);

      // Cases
      cases.forEach((v, i) => {
        const x = i * largeur;
        if (i === surlignee) { ctx.fillStyle = 'rgba(255,204,0,.35)'; ctx.fillRect(x, HAUT_CASES, largeur, H - HAUT_CASES); }
        ctx.fillStyle = v === max ? '#ffcc00' : '#ffffff';
        ctx.font = 'bold ' + (String(v).length > 2 ? 13 : 15) + 'px system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(v), x + largeur / 2, H - 22);
      });
      ctx.strokeStyle = '#b8acd6'; ctx.lineWidth = 3;
      for (let k = 1; k < cases.length; k++) {
        ctx.beginPath(); ctx.moveTo(k * largeur, HAUT_CASES); ctx.lineTo(k * largeur, H); ctx.stroke();
      }

      // Clous
      ctx.fillStyle = '#e9e3ff';
      clous.slice(0, -1).forEach(l => l.forEach(c => { ctx.beginPath(); ctx.arc(c.x, c.y, R_CLOU, 0, Math.PI * 2); ctx.fill(); }));

      // Bille
      if (bille) {
        const g = ctx.createRadialGradient(bille.x - 3, bille.y - 3, 1, bille.x, bille.y, R_BILLE);
        g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#9aa4b5');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(bille.x, bille.y, R_BILLE, 0, Math.PI * 2); ctx.fill();
      }
    }

    function lancer(caseCible) {
      surlignee = -1;
      const trajet = trouverChute(caseCible, cases.length, clous);
      return new Promise(resolve => {
        if (!trajet) { surlignee = caseCible; dessiner(); return resolve(); }
        let i = 0;
        const PAS_PAR_IMAGE = 1; // 1 pas de physique par image ≈ 3-4 s de chute
        function image() {
          i = Math.min(i + PAS_PAR_IMAGE * 2, trajet.length - 2);
          dessiner({ x: trajet[i], y: trajet[i + 1] });
          if (i < trajet.length - 2) requestAnimationFrame(image);
          else { surlignee = caseCible; dessiner({ x: trajet[i], y: trajet[i + 1] }); resolve(); }
        }
        requestAnimationFrame(image);
      });
    }

    function surligner(i) { surlignee = i; dessiner(); }

    window.addEventListener('resize', () => dessiner());
    return { dessiner: () => dessiner(), lancer: lancer, surligner: surligner };
  }

  global.Pachinko = { creer: creer, _simuler: simuler, _trouverChute: trouverChute, _clous: construireClous };
})(typeof window !== 'undefined' ? window : globalThis);
