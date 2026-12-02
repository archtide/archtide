const helper = require('./helper');
const lodash = require('lodash');
import('./esm.mjs').then((m) => m.run(helper, lodash));
