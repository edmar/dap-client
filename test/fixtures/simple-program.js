// Simple program for step-by-step debugging

function add(a, b) {
  const sum = a + b;
  return sum;
}

function multiply(a, b) {
  const product = a * b;
  return product;
}

function main() {
  console.log('Starting program');

  const x = 5;
  const y = 10;

  const addResult = add(x, y);
  console.log('Addition:', addResult);

  const mulResult = multiply(x, y);
  console.log('Multiplication:', mulResult);

  console.log('Program finished');
}

main();
