// The Help panel: [title, blocks], where a block is text, { steps }, or { list: [[name, meaning]] }.
export default [
  ['Your first message', [
    'Enigma swaps each letter you type for another one. Type the swapped letters back in from the same starting point, and your message returns.',
    { title: 'Encrypt', steps: [
      'Look at the numbers in the three rotor windows. That is your start position, and the paper notes it too.',
      'Type a short message, such as HELLO, on your keyboard or on the keys in the picture. For each letter, a lamp lights with the encrypted letter.',
      'Read the result on the paper, under OUTPUT.'] },
    { title: 'Decrypt', steps: [
      'Press Copy.',
      'Press Back to start, or Start over on a phone. The rotors return to the start position and the paper is cleared.',
      'Press Enter text, paste the letters and press Run through Enigma. Your message appears under OUTPUT.'] },
    'To read a long message, scroll the paper. Enigma has no space bar or numbers. Operators typed X between words and spelled numbers out.',
  ]],
  ['Send a secret to someone', [
    'The other person needs an Enigma set up exactly like yours. The settings are the key, so send them in private.',
    { steps: [
      'Choose the machine, rotors, ring settings, positions and reflector with the Rotors button.',
      'Connect a few pairs of letters on the plugboard.',
      'Press Share settings, on a small screen under More, and send the link. It sets up their Enigma when they open it. The paper lists the settings too, if you would rather tell them.',
      'Type your message, press Copy and send them the output, apart from the link.',
      'They press Enter text, paste your output and read your message.'] },
    'If the result is nonsense, one setting is different. Check the start position first, because the rotors move with every letter.',
  ]],
  ['See it from the front', [
    'Tilt the machine to look at the plugboard and its cables, or at the keys and lamps from above.',
    { list: [
      ['Front view', 'Tilts the machine to show the plugboard. Press it again for the view from above.'],
      ['Drag', 'Drag the desk or the wooden box up to see more of the front, or down to see more of the top.'],
      ['Follow a cable', 'With a mouse, point at a cable or a plug. The whole cable lights up and a label names its two letters.']] },
    'Everything works in every view. Low down, the keys hide some lamps, so a panel shows all of them from above. The rotor positions are also at the top of the page.',
  ]],
  ['Plugboard', [
    'Each cable swaps two letters before and after the rotors. With E and L joined, pressing E acts like pressing L.',
    { list: [
      ['Connect', 'Drag from one socket to another. The front view makes this easier.'],
      ['Move an end', 'Drag a plug to another socket.'],
      ['Remove', 'Press a plug, or drag it off the board.'],
      ['Type them', 'The Rotors panel has a box for cables. Write pairs such as AR GK OX.']] },
    'Operators usually used ten cables. You can use up to 13, one for every pair of letters.',
  ]],
  ['Rotors', [
    'The rotors do the scrambling. The right one moves with every letter and now and then moves the next one, so the same key gives a different letter each time.',
    { list: [
      ['Turn a rotor', "Drag its metal wheel up or down. Press the wheel's top or bottom half to move it by one."],
      ['Rotor', 'Press Rotors to choose three of the five rotors and their order.'],
      ['Position', 'The number that shows in the window.'],
      ['Ring setting', 'Turns the numbers on a rotor relative to its wiring. It is one more thing both sides must set the same.'],
      ['Reflector', 'Sends the current back through the rotors. The army mostly used B.']] },
    'Changing a setting starts a new paper. Undo brings the old one back.',
  ]],
  ["The Navy's M4", [
    'In 1942 the German U-boats switched to the M4, an Enigma with a fourth rotor. The codebreakers at Bletchley Park were shut out of their messages for most of that year.',
    { steps: [
      'Press Rotors and choose M4 (U-boats) at the top.',
      'Pick Beta or Gamma as the fourth rotor. It sits on the left, and it never moves by itself.',
      'Choose three of the eight other rotors. VI, VII and VIII were only used by the Navy, and they move the next rotor twice as often.'] },
    { list: [
      ['Letters', "The Navy's rotors show letters instead of numbers."],
      ['Reflectors', 'The M4 has only B and C, in a thin version that leaves room for the fourth rotor.'],
      ['Matches the Enigma I', 'With Beta at ring A and position A, the M4 works just like an Enigma I with the same reflector. That is how U-boats could still talk to everyone else.']] },
  ]],
  ['Signal path', [
    'Press Signal path to see how the last letter was scrambled.',
    { list: [
      ['Amber', 'The current on its way in: from the key, through the plugboard and the rotors, to the reflector.'],
      ['Blue', 'The way back through the rotors and the plugboard to the lamp.']] },
    'The current never returns on the wire it came in on, so a letter can never turn into itself. That weakness helped the codebreakers at Bletchley Park.',
  ]],
  ['Sound', [
    'The Sound button turns the sounds of the keys, rotors and cables on and off. While it is on, they play on an iPhone or iPad in Silent Mode too, and may pause your music.',
    'No sound? Turn up the volume. If it stays quiet, turn off Silent Mode.',
  ]],
  ['Keyboard shortcuts', [
    { list: [
      ['A to Z', 'Press a key on the machine'],
      ['Backspace', 'Take back the last letter'],
      ['Ctrl-C or Command-C', 'Copy the output'],
      ['Ctrl-V or Command-V', 'Run the text on the clipboard through the machine. Umlauts are spelled out, and anything else that is not a letter is skipped. Settings that someone shared set up the machine, and settings from the Bombe page decode their message too'],
      ['Ctrl-Z or Command-Z', 'Undo a change of settings, a paste or Back to start'],
      ['Page Up and Page Down', 'Scroll the paper. Home and End go to the start and the end'],
      ['Down and Up Arrow', 'Tilt toward the front or the top'],
      ['?', 'Open this help']] },
  ]],
  ['About this page', [
    'Everything happens in your browser. Your messages and settings stay on this device, unless you press Translate with Google. After the first visit the page opens without internet.',
    'Word lists: wordfreq by Robyn Speer and the german-nouns package, both CC BY-SA 4.0.',
  ]],
];
