const fs = require('fs');
const shops = JSON.parse(fs.readFileSync('server/data/shops.json', 'utf8'));
for (const s of shops) {
  const pMin = s.pricing?.min_order_amount;
  const sMin = s.pricing?.services?.min_order_amount;
  const setMin = s.settings?.min_order_amount;
  if (pMin > 5 || sMin > 5 || setMin > 5) {
    console.log(`Shop: ${s.id} (${s.name}): pMin=${pMin}, sMin=${sMin}, setMin=${setMin}`);
  }
}
