'use strict';

const http = require('http');
const state = 1;

//This is the data we are posting, it needs to be a string or a buffer
let turnOn = '{"id":203,"ts":1479442995438,"c":[{"id":204,"ts":1479442995438,"code":26,"o":[{"state": 27}]}]}';
turnOn = '{"state": 1}';
const turnOff = '{"state": 0}';

//The url we want is `www.nodejitsu.com:1337/`
const options = {
  host: 'localhost',
  path: '/',
  //since we are listening on a custom port, we need to specify it by hand
  port: '8031',
  //This is what changes the request to a POST request
  method: 'POST'
};

const callback = function(response) {
  let str = ''
  response.on('data', function (chunk) {
    str += chunk;
  });

  response.on('end', function () {
    console.log(str);

  });
}

const req = http.request(options, callback);
req.write(turnOn);

req.end();
setTimeout(function() {
	const req = http.request(options, callback);
	req.write(turnOff);

	req.end();

}, 6000);

