/**
 * An invented map for Distributors → Responsible: the areas and the points of the smaller towns are examples, drawn to
 * one scale in the units of `MAP_SIZE`. The page of a real country takes the borders of its districts here.
 */
export const MAP_SIZE = { width: 700, height: 570 };

export interface Area {
    name: string;
    /** The place of the model (`place[place]`) that the area stands for; null when the model has none. */
    place: string | null;
    /** The middle of the area. */
    x: number;
    y: number;
    path: string;
}

export const AREAS: readonly Area[] = [
    { name: "Northport", place: "Northport", x: 80, y: 87, path: "M30 24L125 36L135 124L32 163Z" },
    { name: "Eastvale", place: "Eastvale", x: 200, y: 92, path: "M125 36L287 33L255 174L135 124Z" },
    { name: "Westbrook", place: "Westbrook", x: 336, y: 98, path: "M287 33L385 38L419 147L255 174Z" },
    { name: "Southgate", place: "Southgate", x: 464, y: 94, path: "M385 38L530 33L521 156L419 147Z" },
    { name: "Riverton", place: "Riverton", x: 603, y: 97, path: "M530 33L673 38L688 162L521 156Z" },
    { name: "Lakeside", place: "Lakeside", x: 79, y: 206, path: "M32 163L135 124L127 279L21 256Z" },
    { name: "Hillcrest", place: "Hillcrest", x: 201, y: 209, path: "M135 124L255 174L288 259L127 279Z" },
    { name: "Stonebridge", place: "Stonebridge", x: 337, y: 212, path: "M255 174L419 147L385 266L288 259Z" },
    { name: "Oakfield", place: "Oakfield", x: 461, y: 214, path: "M419 147L521 156L519 288L385 266Z" },
    { name: "Maplewood", place: "Maplewood", x: 601, y: 220, path: "M521 156L688 162L676 275L519 288Z" },
    { name: "Fairview", place: "Fairview", x: 83, y: 327, path: "M21 256L127 279L148 386L37 388Z" },
    { name: "Greendale", place: "Greendale", x: 207, y: 336, path: "M127 279L288 259L266 422L148 386Z" },
    { name: "Harborview", place: "Harborview", x: 331, y: 341, path: "M288 259L385 266L384 417L266 422Z" },
    { name: "Ashford", place: "Ashford", x: 455, y: 347, path: "M385 266L519 288L531 417L384 417Z" },
    { name: "Brookside", place: "Brookside", x: 600, y: 349, path: "M519 288L676 275L673 417L531 417Z" },
    { name: "Cedarville", place: "Cedarville", x: 88, y: 468, path: "M37 388L148 386L137 542L31 558Z" },
    { name: "Elmwood", place: "Elmwood", x: 211, y: 477, path: "M148 386L266 422L292 558L137 542Z" },
    { name: "Glenwood", place: "Glenwood", x: 344, y: 485, path: "M266 422L384 417L436 544L292 558Z" },
    { name: "Kingsford", place: "Kingsford", x: 479, y: 481, path: "M384 417L531 417L564 545L436 544Z" },
    { name: "Milltown", place: "Milltown", x: 610, y: 484, path: "M531 417L673 417L672 558L564 545Z" },
];

/** The places of the model that are towns inside an area, each at its own point. */
export const TOWNS: readonly { place: string; x: number; y: number }[] = [
    { place: "Birch Hill", x: 121, y: 376 },
    { place: "Clearwater", x: 270, y: 314 },
    { place: "Foxton", x: 604, y: 278 },
    { place: "Pine Grove", x: 381, y: 298 },
    { place: "Redstone", x: 524, y: 245 },
    { place: "Willow Creek", x: 366, y: 187 },
];
