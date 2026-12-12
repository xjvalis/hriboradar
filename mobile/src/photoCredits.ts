// Attribution for every species photo in assets/mushrooms (all Wikimedia
// Commons). CC BY / CC BY-SA require naming the author and licence where
// users see the photo, so SpeciesDetailSheet shows these. When adding a species
// photo in photos.tsx, add its credit here too. All photos are cropped and
// resized to 520x650.
export interface PhotoCredit {
  author: string;
  license: string;
  source: string; // Commons file page
}

export const PHOTO_CREDITS: Record<string, PhotoCredit> = {
  "hrib-smrkovy": {
    author: "Holger Krisp",
    license: "CC BY 3.0",
    source: "https://commons.wikimedia.org/wiki/File:(Gemeine_Steinpilz)_Boletus_edulis.jpg",
  },
  "liska-obecna": {
    author: "George Chernilevsky",
    license: "volné dílo",
    source: "https://commons.wikimedia.org/wiki/File:Cantharellus_cibarius_2009_G2.jpg",
  },
  "klouzek-slizky": {
    author: "Achim Lammerts",
    license: "CC BY-SA 4.0",
    source: "https://commons.wikimedia.org/wiki/File:2025-10-15_D500-1030_Achim-Lammerts_Suillus-luteus.jpg",
  },
  "ryzec-smrkovy": {
    author: "Holger Krisp",
    license: "CC BY 3.0",
    source: "https://commons.wikimedia.org/wiki/File:Fichten-Reizker_Lactarius_deterrimus.jpg",
  },
  "kozak-brezovy": {
    author: "Holger Krisp",
    license: "CC BY 3.0",
    source: "https://commons.wikimedia.org/wiki/File:Gemeine_Birkenpilz_Leccinum_scabrum.jpg",
  },
  "klouzek-zrnity": {
    author: "Holger Krisp",
    license: "CC BY 3.0",
    source: "https://commons.wikimedia.org/wiki/File:K%C3%B6rnchen-R%C3%B6hrling_Suillus_granulatus_1.jpg",
  },
  "kotrc-kadeřavy": {
    author: "Dominicus Johannes Bergsma",
    license: "CC0",
    source: "https://commons.wikimedia.org/wiki/File:Grote_sponszwam_(Sparassis_crispa)._09-11-2023._(d.j.b).jpg",
  },
  "kremenac-osikovy": {
    author: "Hans Hillewaert",
    license: "CC BY-SA 4.0",
    source: "https://commons.wikimedia.org/wiki/File:Leccinum_aurantiacum.jpg",
  },
  "ciruvka-fialova": {
    author: "Jörg Hempel",
    license: "CC BY-SA 3.0 DE",
    source: "https://commons.wikimedia.org/wiki/File:Lepista_nuda_LC0372.jpg",
  },
  "smrz-obecny": {
    author: "Bernd Haynold",
    license: "CC BY-SA 2.5",
    source: "https://commons.wikimedia.org/wiki/File:Morchella_esculenta_300405.jpg",
  },
  "penizovka-sametonoha": {
    author: "JackyM59",
    license: "CC BY-SA 4.0",
    source: "https://commons.wikimedia.org/wiki/File:Collybie_%C3%A0_pied_velout%C3%A9_(Flammulina_velutipes).jpg",
  },
  "hliva-ustricna": {
    author: "Dominicus Johannes Bergsma",
    license: "CC BY-SA 4.0",
    source: "https://commons.wikimedia.org/wiki/File:Gewone_oesterzwam_(Pleurotus_ostreatus)_31-12-2020_(d.j.b.)_03.jpg",
  },
  "hrib-dubovy": {
    author: "Björn S...",
    license: "CC BY-SA 2.0",
    source: "https://commons.wikimedia.org/wiki/File:Boletus_reticulatus_(28539035004).jpg",
  },
  "kremenac-brezovy": {
    author: "Andreas Kunze",
    license: "CC BY-SA 3.0",
    source: "https://commons.wikimedia.org/wiki/File:2006-09-02_Leccinum_versipelle.jpg",
  },
  "bedla-vysoka": {
    author: "Pierre André Leclercq",
    license: "CC BY-SA 4.0",
    source: "https://commons.wikimedia.org/wiki/File:Boeschepe.-_Macrolepiota_procera_dans_un_pr%C3%A9_en_2019.jpg",
  },
  "holubinka-nazelenala": {
    author: "Björn S...",
    license: "CC BY-SA 2.0",
    source: "https://commons.wikimedia.org/wiki/File:Green-cracking_Russula_-_Russula_virescens_(36809338303).jpg",
  },
  "muchomurka-ruzovka": {
    author: "Archenzo",
    license: "CC BY-SA 3.0",
    source: "https://commons.wikimedia.org/wiki/File:Amanita_rubescens.JPG",
  },
  "vaclavka-obecna": {
    author: "Stu's Images",
    license: "CC BY-SA 4.0",
    source: "https://commons.wikimedia.org/wiki/File:Armillaria_mellea,_Honey_Fungus,_UK,_3.jpg",
  },
};
