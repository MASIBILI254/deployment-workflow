import arcjet, { shield, detectBot, slidingWindow } from '@arcjet/node';

const isProduction = process.env.NODE_ENV === 'production';

const aj = arcjet({
  key: process.env.ARCJET_KEY,

  rules: [
    shield({
      mode: isProduction ? 'LIVE' : 'DRY_RUN',
    }),

    detectBot({
      mode: isProduction ? 'LIVE' : 'DRY_RUN',
      allow: [
        'CATEGORY:SEARCH_ENGINE',
        'CATEGORY:PREVIEW',
      ],
    }),

    slidingWindow({
      mode: isProduction ? 'LIVE' : 'DRY_RUN',
      interval: '2s',
      max: 20,
    }),
  ],
});

export default aj;

