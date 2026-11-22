import { calculateFilePrice, calculateOrderTotal, DEFAULT_PRICING } from './client/src/utils/order.js';
import fs from 'fs';

const shops = JSON.parse(fs.readFileSync('server/data/shops.json', 'utf8'));
const shop = shops.find(s => s.id === 'shop_smart_print');

const file = {
  originalName: 'test.pdf',
  pages: 1,
  settings: {
    printType: 'print',
    color: 'bw',
    sides: 'single',
    copies: 1,
    paperSize: 'A4',
    pagesPerSheet: 1,
    pageRange: 'all'
  }
};

const filePrice = calculateFilePrice(file, file.settings, shop.pricing);
console.log('filePrice:', filePrice);
const orderTotal = calculateOrderTotal([filePrice], shop.pricing);
console.log('orderTotal:', orderTotal);
