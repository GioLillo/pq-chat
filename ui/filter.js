// ui/filter.js: the display filter language of the Inspector.
//
//   pqhs, pqmsg, oracle    protocol
//   local                  events that were not sent on the wire
//   src, dst               alice, bob, eve            src == alice
//   type                   keyshare, encaps, ...      type == encaps
//   kem                    x25519, mlkem              kem == mlkem  (packet contains such bytes)
//   len, no, time          numbers                    len > 100
//   operators              ==  !=   and for numbers also  <  <=  >  >=
//   combine with           &&  ||  !  ( )             && binds tighter than ||
//
// compileFilter(text) returns a function packet => true/false, or throws an Error that
// explains what is wrong. It works in two stages: split the text into tokens, then read
// the tokens with one small function per grammar rule (a "recursive descent" parser):
//
//   or    =  and  ( "||" and )*
//   and   =  not  ( "&&" not )*
//   not   =  "!" not  |  "(" or ")"  |  test
//   test  =  protocol  |  field operator value

const FLAGS = {
  pqhs: p => p.proto === 'PQHS',
  pqmsg: p => p.proto === 'PQMSG',
  oracle: p => p.proto === 'ORACLE',
  local: p => !p.onWire,
};

// Text fields: allowed values, and whether a packet has a given value.
const PEOPLE = ['alice', 'bob', 'eve'];
const TEXT = {
  src: { values: PEOPLE, has: (p, v) => p.src.toLowerCase() === v },
  dst: { values: PEOPLE, has: (p, v) => p.dst.toLowerCase() === v },
  type: { values: ['keyshare', 'encaps', 'keyderived', 'message', 'oraclequery', 'oracleanswer'], has: (p, v) => p.type.toLowerCase() === v },
  kem: { values: ['x25519', 'mlkem'], has: (p, v) => p.kems.has(v) },
};

const NUMBER = { len: p => p.bytes.length, no: p => p.no, time: p => p.time };
const COMPARE = {
  '==': (a, b) => a === b, '!=': (a, b) => a !== b,
  '<': (a, b) => a < b, '<=': (a, b) => a <= b,
  '>': (a, b) => a > b, '>=': (a, b) => a >= b,
};

function tokenize(text) {
  const tokens = text.toLowerCase().match(/&&|\|\||[=!<>]=|[<>!()]|[\w.]+|\S/g) ?? [];
  const bad = tokens.find(t => !/^(&&|\|\||[=!<>]=|[<>!()]|[\w.]+)$/.test(t));
  if (bad) throw new Error(`Unexpected "${bad}"`);
  return tokens;
}

export function compileFilter(text) {
  const tokens = tokenize(text);
  if (tokens.length === 0) return () => true; // empty filter: show everything
  let at = 0;
  const accept = t => tokens[at] === t && Boolean(++at); // consume t if it comes next

  function or() {
    let left = and();
    while (accept('||')) { const a = left, b = and(); left = p => a(p) || b(p); }
    return left;
  }
  function and() {
    let left = not();
    while (accept('&&')) { const a = left, b = not(); left = p => a(p) && b(p); }
    return left;
  }
  function not() {
    if (accept('!')) { const inner = not(); return p => !inner(p); }
    if (accept('(')) {
      const inner = or();
      if (!accept(')')) throw new Error('Missing ")"');
      return inner;
    }
    return test();
  }
  function test() {
    const name = tokens[at++];
    if (name === undefined) throw new Error('The filter is incomplete');
    if (!/^\w/.test(name)) throw new Error(`Unexpected "${name}"`);
    if (Object.hasOwn(FLAGS, name)) return FLAGS[name];
    const isText = Object.hasOwn(TEXT, name);
    if (!isText && !Object.hasOwn(NUMBER, name)) throw new Error(`Unknown name "${name}"`);

    const op = tokens[at++];
    if (!Object.hasOwn(COMPARE, op ?? '')) throw new Error(`Expected an operator after "${name}", such as ==`);
    const value = tokens[at++];
    if (value === undefined) throw new Error(`Expected a value after "${name} ${op}"`);

    if (isText) {
      const { values, has } = TEXT[name];
      if (op !== '==' && op !== '!=') throw new Error(`"${name}" only supports == and !=`);
      if (!values.includes(value)) throw new Error(`"${name}" can be: ${values.join(', ')}`);
      return op === '==' ? p => has(p, value) : p => !has(p, value);
    }
    if (!/^\d+(\.\d+)?$/.test(value)) throw new Error(`"${name}" needs a number`);
    return p => COMPARE[op](NUMBER[name](p), Number(value));
  }

  const filter = or();
  if (at < tokens.length) throw new Error(`Unexpected "${tokens[at]}"`);
  return filter;
}
