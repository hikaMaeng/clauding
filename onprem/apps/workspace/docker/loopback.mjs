import net from 'node:net';

net.createServer(client => {
  const relay = net.connect('/run/apibond/api.sock');
  client.on('error', () => relay.destroy()).on('close', () => relay.destroy());
  relay.on('error', () => client.destroy()).on('close', () => client.destroy());
  client.pipe(relay).pipe(client);
}).listen(18180, '127.0.0.1');
