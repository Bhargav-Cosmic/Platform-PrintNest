const fs = require('fs');
const shops = JSON.parse(fs.readFileSync('server/data/shops.json', 'utf8'));
for (const s of shops) {
  for (const [k, v] of Object.entries(s)) {
    if (v === 100 || v === '100') {
      console.log(`Direct match in shop ${s.id} (${s.name}): ${k}=${v}`);
    }
  }
  if (s.pricing) {
    for (const [k, v] of Object.entries(s.pricing)) {
      if (v === 100 || v === '100') {
        console.log(`Pricing match in shop ${s.id} (${s.name}): ${k}=${v}`);
      }
    }
    if (s.pricing.services) {
      for (const [k, v] of Object.entries(s.pricing.services)) {
        if (v === 100 || v === '100') {
          console.log(`Services pricing match in shop ${s.id} (${s.name}): ${k}=${v}`);
        }
      }
    }
  }
  if (s.settings) {
    for (const [k, v] of Object.entries(s.settings)) {
      if (v === 100 || v === '100') {
        console.log(`Settings match in shop ${s.id} (${s.name}): ${k}=${v}`);
      }
    }
  }
}
