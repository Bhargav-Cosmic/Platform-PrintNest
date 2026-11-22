const shopPricing = {

SHOP001: {


print: {

  A4: {
    bw: {
      single: 2,
      double: 3
    },

    color: {
      single: 5,
      double: 8
    }
  },

  A3: {
    bw: {
      single: 4,
      double: 6
    },

    color: {
      single: 10,
      double: 15
    }
  },

  A5: {
    bw: {
      single: 1,
      double: 1.5
    },

    color: {
      single: 3,
      double: 5
    }
  }

},

xerox: {

  A4: {
    bw: 1,
    color: 4
  },

  A3: {
    bw: 3,
    color: 8
  },

  A5: {
    bw: 1,
    color: 3
  }

},

microXerox: {

  twoPerSheet: 2,
  fourPerSheet: 3,
  sixPerSheet: 4

}


}

};

module.exports = shopPricing;
