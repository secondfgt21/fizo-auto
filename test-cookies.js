fetch("http://localhost:3000/api/fizzo/cookies", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ cookies: '[{"name": "test", "value": "test", "domain": "test.com"}]' })
}).then(res => res.json()).then(console.log).catch(console.error);
