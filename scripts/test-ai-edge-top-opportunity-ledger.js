"use strict";
const assert=require("node:assert/strict");
const {summarize,summarizeOnePerMatch,topEntryKey,hasCaptured}=require("./ai-edge-top-opportunity-ledger");
const rows=[
 {target:"MODEL_25",status:"HIT",capturedAt:100,minimumOdds:2,stake:1},
 {target:"MODEL_25",status:"MISS",capturedAt:200,minimumOdds:1.8,stake:1},
 {target:"MODEL_25",status:"OPEN",capturedAt:300,minimumOdds:2.1,stake:1},
 {target:"MODEL_FT",status:"HIT",capturedAt:400,minimumOdds:2.2,stake:1}
];
const s=summarize(rows,"MODEL_25");
assert.equal(s.total,3);
assert.equal(s.HIT,1);
assert.equal(s.MISS,1);
assert.equal(s.OPEN,1);
assert.equal(s.decided,2);
assert.equal(s.totalStaked,2);
assert.equal(s.netProfit,0);
assert.equal(s.roi,0);
assert.equal(s.maxDrawdown,1);
assert.equal(s.stakePerPick,1);
assert.equal(summarize(rows,"MODEL_FT").netProfit,1.2);
const sameMatch=[
 {matchId:"match-1",target:"MODEL_25",status:"OPEN"},
 {matchId:"match-1",target:"MODEL_FT",status:"HIT"}
];
assert.equal(topEntryKey("match-1","MODEL_25"),"match-1|MODEL_25");
assert.equal(hasCaptured(sameMatch,"match-1","MODEL_25"),true);
assert.equal(hasCaptured(sameMatch,"match-1","MODEL_FT"),false);
assert.equal(hasCaptured(sameMatch,"match-1","MODEL_15"),false);
assert.equal(new Set(sameMatch.map(x=>topEntryKey(x.matchId,x.target))).size,2);
assert.equal(hasCaptured([{matchId:"match-2",target:"MODEL_25",status:"OPEN"}],"match-2","MODEL_25"),true);
assert.equal(hasCaptured([{matchId:"match-3",target:"MODEL_25",status:"HIT"}],"match-3","MODEL_25"),false);
assert.equal(hasCaptured([{matchId:"match-3",target:"MODEL_25",status:"UNRESOLVED"}],"match-3","MODEL_25"),false);

const portfolio=summarizeOnePerMatch([
 {matchId:"match-1",target:"MODEL_25",status:"HIT",capturedAt:100,minimumOdds:2},
 {matchId:"match-1",target:"MODEL_FT",status:"MISS",capturedAt:200,minimumOdds:2.2},
 {matchId:"match-2",target:"CARDS_UNDER_4_5",status:"OPEN",capturedAt:150,minimumOdds:1.7},
 {matchId:"match-3",target:"CORNERS_UNDER_9_5",status:"MISS",capturedAt:250,minimumOdds:1.8},
 {matchId:"match-4",target:"MODEL_FT",status:"HIT",capturedAt:300,minimumOdds:2,modelStatus:"EXPERIMENTAL"}
]);
assert.equal(portfolio.total,3,"one portfolio row per match across every TOP module");
assert.equal(portfolio.HIT,1);
assert.equal(portfolio.MISS,1);
assert.equal(portfolio.OPEN,1);
assert.equal(portfolio.totalStaked,2);
assert.equal(portfolio.netProfit,0);
assert.equal(portfolio.roi,0);
assert.equal(portfolio.duplicateSignalsSuppressed,1);
assert.equal(portfolio.stakePerPick,1);

console.log("AI Edge TOP opportunity ledger tests passed.");
