# NeuroPsySuite — Batterie Neuropsychologique, Base Normative & Agent Clinique Local (C++20 / Windows 11)

## Lancement rapide

### Windows 11
Double-cliquez simplement sur **`NeuroPsySuite.exe`** (exécutable natif Windows 11 64-bit autonome, liaison statique sans DLL tierce).

### macOS (Apple Silicon M1/M2/M3/M4 & Intel — Universal `.dmg`)
1. Téléchargez **`NeuroPsySuite-v1.0.0-macOS-Universal.dmg`** depuis les [Releases GitHub](https://github.com/chanachev/NeuroPsySuite/releases/tag/v1.0.0).
2. Ouvrez le `.dmg` et glissez **`NeuroPsySuite.app`** dans le dossier **Applications**.
3. Au premier lancement (application signée localement hors App Store), faites **clic droit → Ouvrir** (ou dans le Terminal : `xattr -cr /Applications/NeuroPsySuite.app`).
4. Les dossiers patients macOS sont stockés localement dans `~/Library/Application Support/NeuroPsySuite`.

- L'application démarre son moteur C++20 local sur `127.0.0.1` et ouvre une fenêtre applicative dédiée (Edge App Mode sur Windows 11, Cocoa/WKWebView natif sur macOS).
- Un **dossier patient de démonstration** (*M. Laurent D., 54 ans, NSC 3*) est préchargé au premier lancement afin d'explorer immédiatement le profil cognitif, la courbe de Gauss, la base normative et l'agent local d'interprétation.
- Les dossiers et calibrations normatives sont enregistrés localement dans le dossier `neuropsy_data/` (confidentialité 100 % hors-ligne).

## Les 16 épreuves neuropsychologiques incluses
1. **TAP / KiTAP** — Alerte tonique & phasique (sonore), Go/No-Go, Attention divisée (mode enfant KiTAP automatique sous 16 ans).
2. **CPT-3** — Attention soutenue & vigilance (détectabilité `d'`, omissions %, commissions %, HRT, variabilité HRT SD).
3. **d2-R** — Attention sélective et concentrée par barrage chronométré (CCT, BZO, E%).
4. **PASAT** — Vitesse de traitement et mémoire de travail auditive avec synthèse vocale française (Score %, Dyades).
5. **Test de Stroop** — Dénomination, Lecture neutre, Interférence couleur-mot (coût I − D et erreurs).
6. **Trail Making Test (TMT-A & TMT-B)** — Canevas interactif (temps A, temps B, coût exécutif B − A, erreurs).
7. **Fluences Verbales** — Phonémique (P/R) et Catégorielle (Animaux/Fruits) sur 60s avec détection automatique des persévérations.
8. **Wisconsin Card Sorting Test (WCST-64)** — 4 cartes clés vectorielles, règle implicite Couleur/Forme/Nombre changeant après 10 réussites consécutives (catégories, erreurs persévératives, pertes de set).
9. **Empan de Corsi** — Planche 9 blocs asymétriques (ordres Endroit et Envers).
10. **CVLT** — Liste A 16 mots × 4 catégories (R1–R5, RLCT, RLLT, RILT, Reconnaissance, Intrusions).
11. **Figure Complexe de Rey-Osterrieth (FCR)** — Modèle vectoriel 18 éléments, canevas de dessin avec couleurs chronologiques, grille de cotation 18 éléments (`/36`), Type I–V et rappel différé.
12. **Batteries d'évaluation des Praxies (Mahieux / Peigneux)** — Gestes symboliques, mimes d'utilisation d'objets, imitation sans signification, praxies constructives et bucco-faciales (`/40`).
13. **BDAE** — Compréhension orale, dénomination sur planches vectorielles, répétition, lecture/écriture et échelle de sévérité (0–5).
14. **Mini-SEA** — Test des Faux-Pas (`/15`) et Reconnaissance des Émotions Faciales (`/15`, 7 émotions d'Ekman) → Composite `/30`.
15. **TOMM** — Validité de la performance en reconnaissance visuelle forcée à 2 choix (Essai 1, Essai 2, Rétention `/50`, seuil clinique ≥ 45).
16. **Échelle d'Intelligence type WAIS-5** — 5 indices composites (ICV, IVS, IRF, IMT, IVT), QIT estimé et analyse d'hétérogénéité (IAG vs ICC).

## Base de données normative & Agent Local
- **64 métriques normatives** stratifiées sur **7 tranches d'âge (6–90 ans)** et **3 niveaux socio-culturels (NSC 1 à 3)** : calcul des scores **Z**, notes **T**, notes standard (1–19), équivalents QI et **percentiles (P0.1 à P99.9)** avec visualisation sur courbe de Gauss et export CSV Excel.
- **Agent Local d'Interprétation (100 % hors-ligne en C++)** : évalue en priorité la validité (TOMM), synthétise les domaines cognitifs, détecte les dissociations sémiologiques (profil CVLT hippocampique vs sous-cortico-frontal, syndrome dysexécutif, hétérogénéité WAIS-5, dissociations fluences/Corsi/FCR), répond aux questions du clinicien en chat et exporte un compte-rendu imprimable/PDF.
- **Passerelle LLM local optionnelle** : si vous exécutez **Ollama** (`127.0.0.1:11434`) ou **llama.cpp server** (`127.0.0.1:8080`) sur votre PC Windows 11, vous pouvez activer l'enrichissement rédactionnel local depuis l'onglet *Agent Local* sans jamais envoyer de données sur Internet.

## Installer Ollama et déployer Mistral (LLM local optionnel)
Le moteur expert neuropsychologique C++ fonctionne 100 % hors-ligne dès le lancement. Pour enrichir les synthèses cliniques et le chat interactif avec un **grand modèle de langage (LLM) 100 % local** :

1. **Installer Ollama pour Windows 11** :
   - Téléchargez l'installeur officiel sur https://ollama.com/download/windows
   - Ou exécutez dans **PowerShell** :
     ```powershell
     winget install Ollama.Ollama
     ```
2. **Télécharger et déployer le modèle Mistral** (une seule fois, ~4,4 Go) :
   ```powershell
   ollama pull mistral
   ```
   *(Alternative plus puissante en français sur PC 16–32 Go RAM / GPU : `ollama pull mistral-nemo` ; alternative ultra-légère : `ollama pull llama3.2:3b`.)*
3. **Vérifier le démarrage du serveur local** :
   - Ollama s'exécute automatiquement en arrière-plan sur `http://127.0.0.1:11434` (icône dans la barre des tâches Windows).
   - Au besoin, démarrez-le manuellement dans PowerShell avec `ollama serve`.
4. **Activer dans NeuroPsySuite** :
   - Ouvrez l'onglet **Agent Local d'Interprétation**.
   - Cliquez sur **« Détecter serveur local »** (le modèle `mistral:latest` est sélectionné automatiquement).
   - Cochez **« Activer l'enrichissement LLM local »**, puis cliquez sur **« ↻ Régénérer la synthèse »**.

> **Confidentialité :** Les requêtes LLM sont strictement limitées à l'interface locale `127.0.0.1`. Aucune donnée patient ne quitte votre ordinateur.

## Recompilation depuis les sources C++20
```powershell
powershell -ExecutionPolicy Bypass -File build.ps1
```

## Avertissement clinique
Les épreuves numériques et la base normative statistique intégrées dans NeuroPsySuite s'appuient sur des paradigmes cliniques originaux et des paramètres de référence issus de la littérature scientifique. Cet outil d'aide à l'évaluation et à la synthèse locale ne remplace pas les cahiers et étalonnages éditeurs officiels ni le diagnostic d'un neuropsychologue clinicien qualifié.

---
**Licence :** Licence libre à partage à l'identique (copyleft fort, voir `LICENSE.txt`)  
**Copyright 2026 Alex CHANACHEV**
