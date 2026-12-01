// Finds the best order to visit stops, given a cost matrix (travel times).
// Point 0 is always the start. Returns an array of indices beginning with 0.
// roundTrip = true means the cost of returning to the start is counted too.
(function (global) {
  'use strict';

  function tourCost(order, m, roundTrip) {
    let c = 0;
    for (let i = 0; i < order.length - 1; i++) c += m[order[i]][order[i + 1]];
    if (roundTrip && order.length > 1) c += m[order[order.length - 1]][order[0]];
    return c;
  }

  // Exact answer (Held-Karp dynamic programming). Fine up to ~13 stops.
  function heldKarp(m, roundTrip) {
    const n = m.length;
    const k = n - 1; // stops excluding start
    const full = 1 << k;
    const dp = new Float64Array(full * k).fill(Infinity);
    const parent = new Int8Array(full * k).fill(-1);

    for (let j = 0; j < k; j++) dp[(1 << j) * k + j] = m[0][j + 1];

    for (let mask = 1; mask < full; mask++) {
      for (let j = 0; j < k; j++) {
        if (!(mask & (1 << j))) continue;
        const cur = dp[mask * k + j];
        if (cur === Infinity) continue;
        for (let nx = 0; nx < k; nx++) {
          if (mask & (1 << nx)) continue;
          const nm = mask | (1 << nx);
          const val = cur + m[j + 1][nx + 1];
          if (val < dp[nm * k + nx]) {
            dp[nm * k + nx] = val;
            parent[nm * k + nx] = j;
          }
        }
      }
    }

    let best = Infinity, last = -1;
    const all = full - 1;
    for (let j = 0; j < k; j++) {
      const val = dp[all * k + j] + (roundTrip ? m[j + 1][0] : 0);
      if (val < best) { best = val; last = j; }
    }

    const order = [];
    let mask = all, j = last;
    while (j !== -1) {
      order.push(j + 1);
      const p = parent[mask * k + j];
      mask &= ~(1 << j);
      j = p;
    }
    order.push(0);
    return order.reverse();
  }

  // Good-enough answer for many stops: nearest neighbour, then improve with 2-opt.
  function heuristic(m, roundTrip) {
    const n = m.length;
    const used = new Array(n).fill(false);
    const order = [0];
    used[0] = true;
    for (let s = 1; s < n; s++) {
      const last = order[order.length - 1];
      let best = -1, bestCost = Infinity;
      for (let j = 1; j < n; j++) {
        if (!used[j] && m[last][j] < bestCost) { bestCost = m[last][j]; best = j; }
      }
      used[best] = true;
      order.push(best);
    }

    let improved = true;
    let cost = tourCost(order, m, roundTrip);
    while (improved) {
      improved = false;
      for (let i = 1; i < n - 1; i++) {
        for (let j = i + 1; j < n; j++) {
          const cand = order.slice(0, i).concat(order.slice(i, j + 1).reverse(), order.slice(j + 1));
          const c = tourCost(cand, m, roundTrip);
          if (c < cost - 1e-9) {
            order.splice(0, n, ...cand);
            cost = c;
            improved = true;
          }
        }
      }
    }
    return order;
  }

  function solve(m, roundTrip) {
    if (m.length <= 2) return m.map((_, i) => i);
    return m.length <= 14 ? heldKarp(m, roundTrip) : heuristic(m, roundTrip);
  }

  // Straight-line distance in metres, used when the routing server is unreachable.
  function haversine(a, b) {
    const R = 6371000, rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  global.RouteOptimizer = { solve, tourCost, haversine };
  if (typeof module !== 'undefined') module.exports = global.RouteOptimizer;
})(typeof window !== 'undefined' ? window : globalThis);
