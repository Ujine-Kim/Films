export interface Film {
  id: string;
  slug: string;
  title: string;
  titleRu: string;
  year: number;
  duration: number; // minutes
  genre: string;
  genreRu: string;
  countries: string;
  countriesRu: string;
  tagline: string;
  taglineRu: string;
  synopsis: string;
  synopsisRu: string;
  poster: string; // gradient + color used as placeholder
  accentColor: string;
  awards: { source: string; quote: string; quoteRu: string }[];
  rentPriceRub: number; // RUB, charged via YooKassa
  rentHours: number;    // how long a rental stays open
  buyPriceRub: number;  // RUB
  comingSoon?: boolean; // shown on the site, but not for sale yet
  trailerFile: string; // filename in /videos/
  filmFile: string;    // filename in /videos/
}

export const films: Film[] = [
  {
    id: "1",
    slug: "the-lyrics",
    title: "The Lyrics",
    titleRu: "Стих",
    year: 2025,
    duration: 11,
    genre: "Soundrama",
    genreRu: "Саундрама",
    countries: "Armenia, Russia",
    countriesRu: "Армения, Россия",
    tagline: "Three stories of lovers who separate in some dimensions and meet in others.",
    taglineRu: "Три истории о влюбленных, которые расстаются в одних измерениях и встречаются в других.",
    synopsis: "Three stories of lovers who separate in some dimensions and meet in others.",
    synopsisRu: "Три истории о влюбленных, которые расстаются в одних измерениях и встречаются в других.",
    poster: "/images/posters/the-lyrics.jpg",
    accentColor: "#c4b08a",
    awards: [],
    rentPriceRub: 199,
    rentHours: 48,
    buyPriceRub: 499,
    trailerFile: "the-lyrics-trailer.mp4",
    filmFile: "the-lyrics-full.mp4"
  },
  {
    id: "2",
    slug: "the-drift",
    title: "The Drift",
    titleRu: "Дрейф",
    year: 2027,
    duration: 36,
    genre: "Road Movie",
    genreRu: "Роуд-муви",
    countries: "Iran, Armenia, Russia",
    countriesRu: "Иран, Армения, Россия",
    tagline: "A couple travel to Iran to find their missing son. Following his trail from city to city, they watch their own relationship unravel. A road drama of fear and love.",
    taglineRu: "Супруги отправляются в Иран на поиски пропавшего сына. Идя по его следу из города в город, они видят, как распадаются их собственные отношения. Дорожная драма о страхе и любви.",
    synopsis: "A couple travel to Iran to find their missing son. Following his trail from city to city, they watch their own relationship unravel. A road drama of fear and love.",
    synopsisRu: "Супруги отправляются в Иран на поиски пропавшего сына. Идя по его следу из города в город, они видят, как распадаются их собственные отношения. Дорожная драма о страхе и любви.",
    poster: "/images/posters/the-drift.jpg",
    comingSoon: true,
    accentColor: "#c47a4a",
    awards: [],
    rentPriceRub: 199,
    rentHours: 48,
    buyPriceRub: 499,
    trailerFile: "the-drift-trailer.mp4",
    filmFile: "the-drift-full.mp4"
  }
];

export interface Director {
  nameEn: string;
  nameRu: string;
  bioEn: string;
  bioRu: string;
  photo: string;
  based: string;
  basedRu: string;
}

export const director: Director = {
  nameEn: "Armenak",
  nameRu: "Арменак",
  bioEn: "Armenak is an Armenian filmmaker working at the intersection of documentary and fiction. His films explore memory, landscape, and the quiet tension between belonging and loss. He has shown work at festivals across Europe and the South Caucasus.",
  bioRu: "Арменак — армянский режиссёр, работающий на пересечении документального и игрового кино. Его фильмы исследуют память, пейзаж и тихое напряжение между принадлежностью и утратой. Его работы показывались на фестивалях по всей Европе и Южному Кавказу.",
  photo: "",
  based: "Yerevan / Amsterdam",
  basedRu: "Ереван / Амстердам"
};
