# Publier MXNestSpirit 4.4.1

## 1. Mettre le dépôt à jour

Pousser le commit « 4.4.1 », ou, sur github.com/MXSPIRIT/mxnestspirit :
"Add file" > "Upload files", glisser README.md, README-fr.md, PUBLIER.md et le
dossier spiritpanel en entier, puis "Commit changes".

## 2. Créer la release 4.4.1

Releases > "Create a new release" :

- Tag : v4.4.1
- Titre : MXNestSpirit 4.4.1 — panneau à onglets, Atelier, logos semés refaits
- Description : le texte ci-dessous
- Glisser MXNestSpirit-4.4.1-panneau.zip dans "Attach binaries"
- "Publish release"

Texte de la release :

    NOUVEAU
    - Panneau à onglets (Nesting, Finitions, Atelier, Encres), compact, pour
      portable comme pour tour. Habillage sobre gris / bleu pétrole.
    - Atelier > Évents de réservoir : coupes d'évacuation d'air en motif
      réglable (longueur, angle, marge, espacement), rangées dans le groupe de la pièce.
    - Atelier > Coupes en un clic : CutContour à ras si absente + 2e coupe
      pleine chair (vinyle + support) décalée vers l'extérieur, sur son calque.
    - Atelier > Recolorer le kit : toutes les couleurs listées, nouvelles
      couleurs en un clic, couleurs de coupe jamais touchées, bouton Annuler.
    - « Semer le logo » refait : logo lu par son masque, copies recalées après
      rotation, plus aucune copie posée sur une pièce.

    CORRIGÉ
    - Une pièce ne dépasse plus de la laize (marge de bord à 0).
    - Le plan de travail descend jusqu'au bas réel des pièces.
    - Un point d'ancrage isolé dans le document faisait échouer le nesting :
      il est maintenant ignoré.

    INSTALLATION
    Dézipper, double-cliquer sur install-windows.bat (Mac : install-mac.command),
    relancer Illustrator : Fenêtre > Extensions > MXNestSpirit.
