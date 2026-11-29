# ARCHIVE — Guide d'utilisation

ARCHIVE rassemble vos documents, vos notes et les liens entre eux dans un seul endroit, sur votre ordinateur.
Ce guide explique comment l'utiliser au quotidien. Une version courte se trouve dans l'application, à la page
**Aide** (icône « ? » en bas de la barre latérale).

> ARCHIVE fonctionne sans compte et sans connexion à Internet. Vos données restent sur cet ordinateur ; seul
> l'assistant IA, facultatif, contacte un service extérieur, et uniquement quand vous lui posez une question.

## Sommaire

1. [Installer ARCHIVE](#1-installer-archive)
2. [Premiers pas](#2-premiers-pas)
3. [Importer des documents](#3-importer-des-documents)
4. [Créer et organiser des notes](#4-créer-et-organiser-des-notes)
5. [Gérer les espaces de travail](#5-gérer-les-espaces-de-travail)
6. [Rechercher dans vos connaissances](#6-rechercher-dans-vos-connaissances)
7. [Relations, graphe et chronologie](#7-relations-graphe-et-chronologie)
8. [Utiliser l'assistant IA](#8-utiliser-lassistant-ia)
9. [Sauvegarder vos données](#9-sauvegarder-vos-données)
10. [Restaurer une sauvegarde](#10-restaurer-une-sauvegarde)
11. [Exporter et vérifier vos données](#11-exporter-et-vérifier-vos-données)
12. [Personnaliser ARCHIVE](#12-personnaliser-archive)
13. [Vos données et votre vie privée](#13-vos-données-et-votre-vie-privée)
14. [Raccourcis clavier](#14-raccourcis-clavier)
15. [En cas de problème](#15-en-cas-de-problème)

---

## 1. Installer ARCHIVE

ARCHIVE s'installe sur Windows 10 (1809 ou plus récent) ou Windows 11, en 64 bits. Il utilise WebView2, présent
par défaut sur Windows 11 et sur Windows 10 à jour ; sinon, l'installateur le télécharge. Deux installateurs sont
proposés :

- **`ARCHIVE_x.y.z_x64-setup.exe`** (recommandé) : installation pour votre compte, sans droits d'administrateur ;
- le fichier **`.msi`** : installation pour tous les utilisateurs de l'ordinateur (droits d'administrateur
  requis).

Tant que l'application n'est pas signée, Windows SmartScreen peut afficher « Windows a protégé votre
ordinateur » : choisissez **Informations complémentaires**, puis **Exécuter quand même**. Le README explique où
obtenir les installateurs.

**Désinstaller** ARCHIVE (Paramètres de Windows › Applications) retire le programme, **jamais vos données** :
elles restent dans `%LOCALAPPDATA%\io.github.lebendo91.archive`. Pour tout effacer, faites d'abord une
sauvegarde, puis supprimez ce dossier vous-même.

## 2. Premiers pas

Au premier lancement, la **Vue d'ensemble** propose de commencer par importer des documents. La barre latérale
donne accès à tous les modules : Bibliothèque, Notes, Graphe de connaissances, Chronologie, Assistant IA, vos
espaces de travail, vos favoris, les éléments récemment ouverts et les archives.

Trois gestes suffisent pour démarrer :

- **Ctrl+Maj+N** crée un espace de travail (études, travail, un projet…). Rien n'y oblige : un document ou une
  note peut rester hors de tout espace.
- **Ctrl+O** importe des fichiers ; vous pouvez aussi les glisser sur la fenêtre.
- **Ctrl+N** crée une note, enregistrée automatiquement pendant que vous écrivez.

Le bouton **Créer**, en haut à droite, regroupe ces actions.

## 3. Importer des documents

**Formats pris en charge** : PDF, DOCX, TXT, Markdown, CSV, JSON, PNG, JPEG et WebP, jusqu'à 512 Mo par fichier.

- Importez avec **Ctrl+O**, le bouton **Importer** de la Bibliothèque, ou en glissant des fichiers sur la
  fenêtre. Les fichiers importés depuis la page d'un espace de travail (ou d'un de ses dossiers) y sont rangés ;
  ailleurs, ils vont dans l'**espace de travail par défaut** s'il y en a un (voir § 12).
- ARCHIVE **copie** chaque fichier dans son propre dossier : votre fichier d'origine n'est jamais déplacé, modifié
  ni supprimé. Un fichier dont le contenu est déjà présent est signalé comme **doublon** au lieu d'être importé
  deux fois. Un fichier illisible ou d'un format non pris en charge est refusé avec la raison ; vous pouvez
  relancer l'import des fichiers en échec.
- Le texte des documents est extrait pour la recherche (page par page pour un PDF).

Dans la **Bibliothèque**, filtrez par format, espace, étiquette, favoris ou date, triez, et passez de la liste à la
grille. Un document s'ouvre dans ARCHIVE (aperçu, texte extrait, informations) ou avec **Ouvrir avec
l'application par défaut**. Depuis sa page ou son menu « … », vous pouvez le renommer, le déplacer dans un espace
ou un dossier, gérer ses étiquettes, le marquer comme favori, l'archiver ou **Exporter une copie…** du fichier.

**Supprimer** un document le met à la **corbeille** (onglet Corbeille de la Bibliothèque), d'où il peut être
restauré. Seule la **suppression définitive**, après confirmation, efface la copie gérée par ARCHIVE — jamais votre
fichier d'origine.

## 4. Créer et organiser des notes

- **Ctrl+N** (ou **Nouvelle note** dans la page Notes) crée une note et place le curseur dans son titre. Elle est
  enregistrée automatiquement ; **Ctrl+S** force l'enregistrement immédiat.
- L'éditeur met en forme titres, gras, italique, listes, listes de tâches, tableaux, citations et blocs de code,
  depuis sa barre d'outils ou au clavier.
- **Lien vers une note ou un document…** relie la note à un autre élément. Chaque document et chaque note montrent
  les notes qui les citent (rétroliens).
- **Importer du Markdown** transforme des fichiers `.md` en notes ; **Exporter en Markdown…** enregistre une note
  sous forme de fichier `.md`.
- Comme les documents, une note se range dans un espace et un dossier, reçoit des étiquettes, devient favorite,
  s'archive ou part à la corbeille.

## 5. Gérer les espaces de travail

Un espace de travail regroupe les documents, les notes et les dossiers d'un même contexte.

- **Créer** : **Ctrl+Maj+N**, « Nouvel espace » dans la barre latérale ou la page « Tous les espaces ». Donnez un
  nom, et si vous le souhaitez une description, une icône et une couleur.
- **Organiser** : chaque espace a sa page (contenu, activité récente, favoris, actions rapides) et ses dossiers,
  que vous pouvez créer, renommer, déplacer et imbriquer. Seul un dossier vide peut être supprimé.
- **Archiver** un espace le retire de la barre latérale sans rien supprimer ; il reste consultable dans les
  archives et peut être désarchivé.
- **Supprimer** un espace : s'il contient quelque chose, ARCHIVE vous demande ce que devient son contenu — le
  déplacer vers un autre espace, ou le conserver sans espace de travail. Rien de ce contenu n'est supprimé.

## 6. Rechercher dans vos connaissances

- **Ctrl+K** ouvre la recherche depuis n'importe quelle page. Elle porte sur les titres, le texte des documents,
  les notes, les étiquettes et les espaces de travail, sans tenir compte des accents ni des majuscules.
- Une expression **entre guillemets** est cherchée telle quelle ; un mot précédé d'un **tiret** est exclu
  (`ne555 -arduino`).
- Des dates sont comprises : « aujourd'hui », « hier », « cette semaine », « la semaine dernière », « ce
  mois-ci », « le mois dernier »… (par exemple « documents importés la semaine dernière »). ARCHIVE affiche
  toujours comment il a compris votre recherche.
- La **page de résultats** filtre par type, espace, étiquette et période. L'historique de vos recherches peut être
  effacé, entrée par entrée ou en entier.

## 7. Relations, graphe et chronologie

- En arrière-plan, sans IA et sans rien envoyer, le **moteur de mémoire** analyse chaque document et chaque note
  (langue, termes caractéristiques) et **suggère** des relations avec d'autres éléments. Une suggestion n'est
  jamais appliquée seule : acceptez-la, changez son type ou rejetez-la. Vous pouvez aussi créer une relation
  vous-même. L'avancement du traitement figure dans Paramètres › Stockage.
- Le **graphe de connaissances** dessine les liens de vos notes et les relations acceptées. Les filtres affichent à
  la demande les suggestions, les espaces, les étiquettes et les concepts ; un clic sur un élément ouvre son
  détail.
- La **chronologie** retrace ce qui s'est passé (imports, notes, relations…), filtrable par type, espace et
  période. L'effacer ne touche à aucun document ni à aucune note.

## 8. Utiliser l'assistant IA

L'assistant est **facultatif**. Il répond à vos questions à partir de ce que **vous choisissez** de partager.

1. **Configurer un fournisseur** : Paramètres › Intelligence artificielle › **Ajouter un fournisseur**
   (Anthropic, OpenAI ou Google Gemini), puis saisissez votre clé API. Elle est rangée dans le **Gestionnaire
   d'identifiants de Windows** — jamais dans la base, les sauvegardes, les exports ou les journaux — et n'est plus
   jamais réaffichée. **Tester la connexion** vérifie la clé sur demande et propose les modèles de votre compte.
   Vous réglez aussi la **longueur maximale des réponses**.
2. **Choisir le contexte** : dans l'assistant, partagez des documents, des notes, un espace de travail, ou rien du
   tout. Avant chaque envoi, ARCHIVE montre **exactement les passages qui partiront**. Les préférences de
   confidentialité (Paramètres › Intelligence artificielle) fixent la part envoyée (réduite, standard ou étendue)
   et l'envoi, ou non, de la conversation avec chaque question.
3. **Lire la réponse** : ce qui vient de vos documents porte une **citation vérifiée** qui ouvre le passage
   d'origine (le PDF s'ouvre à la bonne page) ; ce qui vient des connaissances générales du modèle, ou de son
   interprétation, est signalé comme tel. Une citation qui ne correspond à aucun passage envoyé est signalée.

Les conversations sont conservées localement ; vous pouvez les effacer ou les supprimer (avec confirmation).

## 9. Sauvegarder vos données

Paramètres › Stockage › **Sauvegardes** › **Créer une sauvegarde** : choisissez où l'enregistrer — idéalement sur un
autre disque (clé USB, disque externe, dossier synchronisé de votre choix).

- La sauvegarde est un fichier **ZIP** qui contient la base de données (copie cohérente), une copie de chaque
  document et un manifeste avec l'empreinte de chaque élément. **Aucune clé API** n'y figure.
- L'**historique** liste vos sauvegardes avec leur date, leur taille, leur contenu et leur état. **Vérifier**
  recalcule chaque empreinte et contrôle la base : une sauvegarde altérée est signalée avec ce qui ne va pas.
- **Vérifier un fichier de sauvegarde…** contrôle une sauvegarde venue d'ailleurs (un autre ordinateur, par
  exemple) et l'ajoute à l'historique.
- ARCHIVE copie aussi sa base dans son dossier des sauvegardes avant chaque mise à jour de sa structure.

Faites des sauvegardes régulières : c'est la seule protection contre la perte de l'ordinateur ou du disque.

## 10. Restaurer une sauvegarde

Dans l'historique des sauvegardes, **Restaurer** une sauvegarde :

1. ARCHIVE la **vérifie** ; une sauvegarde altérée n'est jamais restaurée.
2. Une **confirmation** montre sa date et son contenu : la restauration remplace les données actuelles.
3. ARCHIVE **redémarre** et applique la sauvegarde avant d'ouvrir la base.

Les données remplacées ne sont **pas supprimées** : elles sont gardées dans le dossier des sauvegardes
(`backups\before-restore-…`), et une notification au démarrage dit où. Si la restauration échoue, tout est remis
en place ; l'historique des sauvegardes est conservé.

## 11. Exporter et vérifier vos données

- **Exporter vos données** (Paramètres › Stockage) crée, dans le dossier de votre choix, un dossier lisible sans
  ARCHIVE : les fichiers d'origine sous leur nom, rangés par espace et par dossier ; les notes en Markdown avec
  leurs informations en en-tête ; des tableaux CSV (documents, notes, espaces, relations) ; un fichier
  `archive.json` complet. Exportez toute la base ou un seul espace. Ni la corbeille ni aucune clé n'y figurent.
- Le **contrôle d'intégrité** (Paramètres › Stockage) vérifie la base de données, la copie de chaque document et
  l'index de recherche, puis explique chaque problème avec sa réparation sûre : retrouver un fichier perdu
  (accepté seulement s'il est identique à l'original), mettre de côté les fichiers orphelins (jamais supprimés),
  reconstruire l'index de recherche.
- Paramètres › Stockage › **Emplacements** indique où sont la base, les documents, les sauvegardes et les journaux,
  et ouvre chacun de ces dossiers.

## 12. Personnaliser ARCHIVE

**Paramètres › Général** (Ctrl+,) :

- **Langue de l'interface** : français ou anglais, appliquée immédiatement.
- **Au démarrage** : la page qu'ARCHIVE affiche à son ouverture — Vue d'ensemble, Bibliothèque, Notes, ou la
  **dernière page consultée**.
- **Espace de travail par défaut** : les documents importés et les notes créées en dehors d'un espace de travail y
  sont rangés. Un espace archivé ou supprimé ne compte plus.
- **Notifications** : durée d'affichage (standard, prolongée, ou jusqu'à ce que vous les fermiez), et affichage
  ou non des confirmations des actions réussies. Les erreurs, les avertissements et les informations importantes
  s'affichent toujours.

**Paramètres › Apparence** : le thème Obsidian (sombre), la **taille du texte** (100 %, 112,5 % ou 125 % : toute
l'interface s'agrandit dans les mêmes proportions) et les **animations** (comme le demande Windows, ou toujours
réduites).

**Paramètres › Raccourcis clavier** rappelle tous les raccourcis.

## 13. Vos données et votre vie privée

- Tout reste sur cet ordinateur : aucun compte, aucune synchronisation, aucune télémétrie.
- Rien n'est envoyé sur Internet sans action de votre part. Seul l'assistant IA contacte le fournisseur choisi,
  quand vous posez une question ou testez la connexion, avec les seuls passages affichés avant l'envoi.
- Les clés API restent dans le Gestionnaire d'identifiants de Windows. Si celui-ci est indisponible, ARCHIVE le
  dit et garde la clé en mémoire pour la session seulement.
- Les fichiers importés sont copiés et lus, jamais exécutés ; vos fichiers d'origine ne sont jamais modifiés.
- Aucune suppression n'a lieu sans confirmation ; les données remplacées ou orphelines sont mises de côté, jamais
  effacées en silence.

## 14. Raccourcis clavier

| Action | Raccourci |
|---|---|
| Rechercher | Ctrl+K |
| Nouvelle note | Ctrl+N |
| Importer des documents | Ctrl+O |
| Nouvel espace de travail | Ctrl+Maj+N |
| Enregistrer la note en cours | Ctrl+S |
| Ouvrir les paramètres | Ctrl+, |
| Fermer un dialogue, un menu ou la recherche | Échap |

## 15. En cas de problème

- **« ARCHIVE n'a pas pu ouvrir vos données »** : la base est inaccessible (utilisée par un autre programme, disque
  plein, base endommagée) ou a été créée par une version plus récente d'ARCHIVE. Vos données n'ont pas été
  modifiées. **Réessayer** relance l'ouverture ; **Ouvrir le dossier des données** permet de vérifier l'espace
  disque ou de récupérer la copie de sécurité prise avant une mise à jour de structure (dossier des
  sauvegardes). Si la base a été créée par une version plus récente, installez la dernière version d'ARCHIVE.
- **Un document ne s'ouvre plus** : lancez le contrôle d'intégrité (§ 11). Si sa copie est perdue, **Retrouver le
  fichier…** la remet en place à partir du même fichier d'origine.
- **La recherche ne trouve pas un élément récent** : le contrôle d'intégrité signale un index incomplet et propose
  de le reconstruire.
- **Journaux** : Paramètres › Stockage › Emplacements ouvre le dossier des journaux. Ils ne contiennent ni le
  contenu de vos documents ni vos clés API.
