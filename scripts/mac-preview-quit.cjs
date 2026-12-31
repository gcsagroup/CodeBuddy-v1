'use strict';

// Forge already has a private stdin pipe from the launcher. Keep it open:
// closing it also stops Vite, even when the user cancels the quit dialog.
const interrupt = '\x03';

function requestQuit(pipe) {
  if (pipe.writable) pipe.write(interrupt);
}

function listenForQuit(input) {
  let current;
  let pending = false;
  function quit() {
    if (current) current.kill('SIGTERM');
    else pending = true;
  }
  input.on('data', chunk => {
    if (chunk.includes(interrupt)) quit();
  });
  // A stop request may arrive while Forge is still building the main bundle.
  return child => {
    current = child;
    child.once('exit', () => {
      if (current === child) current = undefined;
    });
    if (pending) {
      pending = false;
      quit();
    }
  };
}

module.exports = { requestQuit, listenForQuit };
