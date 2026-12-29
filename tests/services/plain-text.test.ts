/**
 * @fileoverview NPS prose conversion at the normalization boundary.
 * @module tests/services/plain-text.test
 */

import { describe, expect, it } from 'vitest';
import { plainText } from '@/services/nps/plain-text.js';

describe('NPS prose', () => {
  it.each([
    ['<li><a href="https://www.nps.gov/">https://www.nps.gov/</a></li>', '- https://www.nps.gov/'],
    ['<a href="javascript&#x3a;alert(0)">Label</a>', 'Label'],
    [
      '<p><img alt="Trail Ruts Map" src="/map.jpg" /></p>',
      'Trail Ruts Map (https://www.nps.gov/map.jpg)',
    ],
    ['<img alt="A &amp; B" src="mailto:invalid">', 'A & B'],
    ['<img src="https://example.org/b">', 'https://example.org/b'],
    [
      '<a href="/details"><img src="/map.jpg" alt="Map"></a>',
      'Map (https://www.nps.gov/map.jpg) (https://www.nps.gov/details)',
    ],
    ['<ol><li> <p><b>One</b></p><p>Two</p></li><li>Three</li></ol>', '- One\nTwo\n- Three'],
    ['<a href="javascript&#58;alert(0)">Hidden</a>', 'Hidden'],
    ['<a href="javascript&colon;alert(0)">Hidden</a>', 'Hidden'],
    [
      '<a href="/search?q=one&amp;amp;two">Look</a>',
      'Look (https://www.nps.gov/search?q=one&amp;two)',
    ],
    ['<a href=../permit>Apply</a>.', 'Apply (https://www.nps.gov/permit).'],
    [
      '<a title="x > y" HREF = "/tickets?x=1&amp;y=2"><b>Book</b></a>',
      'Book (https://www.nps.gov/tickets?x=1&y=2)',
    ],
    ["<A href='mailto:ask@nps.gov'>Ask</A>", 'Ask (mailto:ask@nps.gov)'],
    ['<a href=tel:123>Call</a>', 'Call (tel:123)'],
    ['<a href=https://example.org>https://example.org</a>', 'https://example.org'],
    ['<a href="//example.org/day"></a>', 'https://example.org/day'],
    ['<a href="http://example.org/a">See</a>', 'See (http://example.org/a)'],
    ['<a href="javaScript:alert(0)">Label</a>', 'Label'],
    ['<a href="data:text/html,body">Body</a>', 'Body'],
    ['<a data-href="/ignored" title="href=/false">Name</a>', 'Name'],
    ['<a href="">Name</a>', 'Name'],
    ['<a href="https://[">Name</a>', 'Name'],
    [
      '<a href="/one"><a href="/two">Next</a>',
      'https://www.nps.gov/one Next (https://www.nps.gov/two)',
    ],
    [
      '<a href="/pets">Service animals </a>and pets',
      'Service animals (https://www.nps.gov/pets) and pets',
    ],
    [
      '<a href="/one">One</a><a href="/two">Two</a>',
      'One (https://www.nps.gov/one) Two (https://www.nps.gov/two)',
    ],
    ['<a href="/permit">Apply</a>(free)', 'Apply (https://www.nps.gov/permit) (free)'],
    ['See <a href="/day"></a>today', 'See https://www.nps.gov/day today'],
    ['<img alt="Map" src="/map.jpg">Start here', 'Map (https://www.nps.gov/map.jpg) Start here'],
    [
      '(<a href="/map">Map</a>), <a href="/a">A</a>/B',
      '(Map (https://www.nps.gov/map)), A (https://www.nps.gov/a)/B',
    ],
    ['A<!-- <b>hidden</b> --> B', 'A B'],
    ['A &amp; B\n\n  C', 'A & B\n\n  C'],
    [
      '<h2>Plan</h2><p>Today<br />Noon</p><ul><li>One</li><li>Two</li></ul>',
      'Plan\nToday\nNoon\n- One\n- Two',
    ],
  ])('converts %s', (input, expected) => {
    expect(plainText(input)).toBe(expected);
  });
  it.each([
    ['  x < 1\n\ny > 3  ', '  x < 1\n\ny > 3  '],
    ['<p>&amp;lt; &lt;20 &gt;5</p>', '&lt; <20 >5'],
    ['<b>North</b> <!-- removed --> entrance', 'North entrance'],
    ['Go <scr<b>ipt>here</scr<b>ipt> now.', 'Go here now.'],
  ])('preserves literal text in %s', (input, expected) => {
    expect(plainText(input)).toBe(expected);
  });
});
