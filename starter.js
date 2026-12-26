// Ten common openings to practise before any games are loaded. c: side you play, n: weight.
const L=(c,o,...lines)=>lines.map(s=>({c,o,m:s.split(' '),r:null,n:1}));
export const STARTER={mine:false,user:'',games:[
...L('w','Italian Game','e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O O-O Re1 a6','e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Be7 O-O O-O Re1 d6','e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5 Bb5+ c6 dxc6 bxc6'),
...L('w','Ruy Lopez','e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O','e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 d4 Nd6 Bxc6 dxc6 dxe5 Nf5','e4 e5 Nf3 Nc6 Bb5 d6 d4 Bd7 Nc3 Nf6'),
...L('w',"Queen's Gambit Declined",'d4 d5 c4 e6 Nc3 Nf6 cxd5 exd5 Bg5 Be7 e3 O-O Bd3 Nbd7','d4 d5 c4 e6 Nc3 c5 cxd5 exd5 Nf3 Nc6 g3 Nf6','d4 d5 c4 e6 Nc3 Be7 Nf3 Nf6 Bf4 O-O e3 c5'),
...L('w','London System','d4 d5 Bf4 Nf6 e3 c5 c3 Nc6 Nd2 e6 Ngf3 Bd6','d4 d5 Bf4 c5 e3 Nc6 c3 Qb6 Qb3 c4','d4 d5 Bf4 Nf6 e3 Bf5 c4 e6 Nc3 Bb4'),
...L('w','Open Sicilian','e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5 Nb3 Be6','e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5 Ndb5 d6','e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6 Bd3 Nf6'),
...L('b','Najdorf Sicilian','e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5 Nb3 Be6 f3 Be7','e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bg5 e6 f4 Be7','e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be2 e5 Nb3 Be7'),
...L('b','Caro-Kann Defense','e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5 Be3 Qb6','e4 c6 d4 d5 exd5 cxd5 Bd3 Nc6 c3 Nf6 Bf4 Bg4','e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6'),
...L('b','French Defense','e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6 a3 Nh6','e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7 e5 Nfd7','e4 e6 d4 d5 Nd2 c5 exd5 exd5 Ngf3 Nc6'),
...L('b',"King's Indian Defense",'d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 O-O Nc6','d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f3 O-O Be3 e5','d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f4 O-O Nf3 c5'),
...L('b','Nimzo-Indian Defense','d4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3 d5 Nf3 c5','d4 Nf6 c4 e6 Nc3 Bb4 Qc2 O-O a3 Bxc3+ Qxc3 d5','d4 Nf6 c4 e6 Nc3 Bb4 Nf3 b6 Bg5 Bb7')]};
