/**
 * Where the sample lists' photos (`public/samples`) came from. The same list
 * is in `docs/sample-photo-credits.md`; a test keeps the two in step.
 */
export interface PhotoCredit {
  /** File name in `public/samples`, without `.webp`. */
  picture: string;
  label: string;
  author: string;
  licence: 'CC0' | 'Public domain';
  source: string;
}

const commons = (file: string) =>
  `https://commons.wikimedia.org/wiki/File:${file}`;

export const PHOTO_CREDITS: readonly PhotoCredit[] = [
  {
    picture: 'pepperoni',
    label: 'Pepperoni',
    author: 'Andy Li',
    licence: 'CC0',
    source: commons('Deep_pan_pepperoni_-_Grind_%26_Slice_2024-04-22.jpg'),
  },
  {
    picture: 'mushrooms',
    label: 'Mushrooms',
    author: 'Fumikas Sagisavas',
    licence: 'CC0',
    source: commons('Light_brown_bisporus_mushroom.jpg'),
  },
  {
    picture: 'pineapple',
    label: 'Pineapple',
    author: 'Julien Pianetti',
    licence: 'CC0',
    source: commons('Pineapple_on_white_table.jpg'),
  },
  {
    picture: 'olives',
    label: 'Olives',
    author: 'Daderot',
    licence: 'CC0',
    source: commons('Black_olives_(pitted)_-_Massachusetts.jpg'),
  },
  {
    picture: 'basil',
    label: 'Basil',
    author: 'TheTechnician27',
    licence: 'CC0',
    source: commons('Sweet_basil_leaves.jpg'),
  },
  {
    picture: 'peppers',
    label: 'Peppers',
    author: 'Fructibus',
    licence: 'CC0',
    source: commons('Three_bell_peppers_2017_A.jpg'),
  },
  {
    picture: 'onions',
    label: 'Onions',
    author: 'Renhour48',
    licence: 'CC0',
    source: commons('Oignons_sur_le_march%C3%A9_A.jpg'),
  },
  {
    picture: 'sausage',
    label: 'Sausage',
    author: 'The Digital Marketing Collaboration',
    licence: 'CC0',
    source: commons('Grilling_Sausages_(Unsplash).jpg'),
  },
  {
    picture: 'tacos',
    label: 'Tacos',
    author: 'Kurt Kaiser',
    licence: 'CC0',
    source: commons('Tacos_in_a_soft_tortilla_4.jpg'),
  },
  {
    picture: 'sushi',
    label: 'Sushi',
    author: 'Syced',
    licence: 'CC0',
    source: commons('Dishes_at_sushi_restaurant_near_Moon_Beach_2.jpg'),
  },
  {
    picture: 'ramen',
    label: 'Ramen',
    author: 'Andy Li',
    licence: 'CC0',
    source: commons(
      'Soy_Milk_Ramen_and_Tonkotsu_Miso_Ramen_by_Goemon_Ramen_Bar.jpg',
    ),
  },
  {
    picture: 'pizza',
    label: 'Pizza',
    author: 'Scott Bauer (USDA Agricultural Research Service)',
    licence: 'Public domain',
    source: commons('Supreme_pizza.jpg'),
  },
  {
    picture: 'salad',
    label: 'Salad bowl',
    author: 'Andy Li',
    licence: 'CC0',
    source: commons('Falafel_Super_Bowl_Salad_-_Leon_2025-10-27.jpg'),
  },
  {
    picture: 'burgers',
    label: 'Burgers',
    author: 'quentin lagache',
    licence: 'CC0',
    source: commons('Burgers_and_Fries_(Unsplash).jpg'),
  },
];
