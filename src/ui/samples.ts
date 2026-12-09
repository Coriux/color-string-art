export interface SampleImage {
  id: string
  title: string
  file: string
  author: string
  license: 'Public domain' | 'CC0'
  sourceUrl: string
}

export const sampleImages: SampleImage[] = [
  {
    id: 'clownfish',
    title: 'Clownfish',
    file: 'clownfish.jpg',
    author: 'Wikimedia Commons contributor (not named on the file page)',
    license: 'Public domain',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Common_clownfish.jpg',
  },
  {
    id: 'whale',
    title: 'Whale tail',
    file: 'whale.jpg',
    author: 'Bernard Spragg. NZ from Christchurch, New Zealand',
    license: 'CC0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Whale_fluke._(8066472006).jpg',
  },
  {
    id: 'kingfisher',
    title: 'Kingfisher',
    file: 'bird.jpg',
    author: 'Frank-2.0',
    license: 'CC0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Eisvogel_kingfisher.jpg',
  },
  {
    id: 'poppy',
    title: 'Red poppy',
    file: 'flower.jpg',
    author: 'George Chernilevsky',
    license: 'Public domain',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Papaver_rhoeas_2017_G1.jpg',
  },
  {
    id: 'pearl-earring',
    title: 'Pearl Earring (Vermeer)',
    file: 'portrait.jpg',
    author: 'Johannes Vermeer',
    license: 'Public domain',
    sourceUrl:
      'https://commons.wikimedia.org/wiki/File:Johannes_Vermeer_-_Girl_with_a_Pearl_Earring_-_670_-_Mauritshuis.jpg',
  },
  {
    id: 'sunset',
    title: 'Sunset',
    file: 'landscape.jpg',
    author: 'Wilfredo Rodríguez (Wilfredor)',
    license: 'CC0',
    sourceUrl:
      'https://commons.wikimedia.org/wiki/File:Backlit_Margarita_Island_Sunset_in_Las_Guevaras,_Venezuela_CaptureNX2.jpg',
  },
]
