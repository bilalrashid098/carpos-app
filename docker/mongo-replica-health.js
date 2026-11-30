try {
  const hello = db.adminCommand({ hello: 1 });
  if (hello.setName === 'rs0' && hello.isWritablePrimary) {
    quit(0);
  }
} catch (error) {
  quit(1);
}

try {
  rs.initiate({
    _id: 'rs0',
    members: [{ _id: 0, host: 'localhost:27017' }],
  });
} catch (error) {
  // Already initiated, or mongod is not ready for initiate yet.
}

quit(1);
