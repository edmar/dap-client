// Sample TypeScript program for debugging demonstration

interface Person {
  name: string;
  age: number;
}

function greet(person: Person): string {
  const greeting = `Hello, ${person.name}!`;
  return greeting;
}

function calculate(a: number, b: number): number {
  const sum = a + b;
  const product = a * b;
  const result = sum + product;
  return result;
}

function processArray(numbers: number[]): number[] {
  const doubled: number[] = [];

  for (let i = 0; i < numbers.length; i++) {
    const value = numbers[i];
    const doubledValue = value * 2;
    doubled.push(doubledValue);
  }

  return doubled;
}

function main() {
  console.log('Starting sample program...');

  const person: Person = {
    name: 'Alice',
    age: 30
  };

  const message = greet(person);
  console.log(message);

  const x = 10;
  const y = 20;
  const calcResult = calculate(x, y);
  console.log(`Calculation result: ${calcResult}`);

  const numbers = [1, 2, 3, 4, 5];
  const doubled = processArray(numbers);
  console.log('Doubled numbers:', doubled);

  console.log('Program completed!');
}

main();
