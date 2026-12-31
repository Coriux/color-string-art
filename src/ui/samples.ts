export interface SampleCrop {
  left: number
  top: number
  size: number
}

export interface SampleImage {
  id: string
  title: string
  file: string
  author: string
  license: 'Public domain' | 'CC0'
  sourceUrl: string
  crop: SampleCrop
}

export const sampleImages: SampleImage[] = [
  {
    id: 'clownfish',
    title: 'Clownfish',
    file: 'clownfish.jpg',
    author: 'Jan Derk',
    license: 'Public domain',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Common_clownfish.jpg',
    crop: { left: 198, top: 0, size: 440 },
  },
  {
    id: 'whale',
    title: 'Whale tail',
    file: 'whale.jpg',
    author: 'Bernard Spragg. NZ from Christchurch, New Zealand',
    license: 'CC0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Whale_fluke._(8066472006).jpg',
    crop: { left: 200, top: 0, size: 652 },
  },
  {
    id: 'kingfisher',
    title: 'Kingfisher',
    file: 'bird.jpg',
    author: 'Frank-2.0',
    license: 'CC0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Eisvogel_kingfisher.jpg',
    crop: { left: 100, top: 140, size: 420 },
  },
  {
    id: 'poppy',
    title: 'Red poppy',
    file: 'flower.jpg',
    author: 'George Chernilevsky',
    license: 'Public domain',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Papaver_rhoeas_2017_G1.jpg',
    crop: { left: 178, top: 0, size: 610 },
  },
  {
    id: 'pearl-earring',
    title: 'Pearl Earring (Vermeer)',
    file: 'portrait.jpg',
    author: 'Johannes Vermeer',
    license: 'Public domain',
    sourceUrl:
      'https://commons.wikimedia.org/wiki/File:Johannes_Vermeer_-_Girl_with_a_Pearl_Earring_-_670_-_Mauritshuis.jpg',
    crop: { left: 200, top: 40, size: 740 },
  },
  {
    id: 'sunset',
    title: 'Sunset',
    file: 'landscape.jpg',
    author: 'Wilfredo Rodríguez (Wilfredor)',
    license: 'CC0',
    sourceUrl:
      'https://commons.wikimedia.org/wiki/File:Backlit_Margarita_Island_Sunset_in_Las_Guevaras,_Venezuela_CaptureNX2.jpg',
    crop: { left: 60, top: 0, size: 646 },
  },
]
