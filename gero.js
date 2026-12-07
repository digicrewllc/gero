'use strict';

const util = require('util');
const fs = require('fs');
const skky = require('./skky');
const constants = require('./constants');
const iot = require('./iot');
const gpio = require('./gpio');
const app = require('./index');
const policy = require('./policy');

const exec = require('child_process').exec;

function puts(error, stdout, stderr) {
	//console.log(stdout);
	if (error) {
		console.error('exec error: ' + error);
		return;
	}

	console.log('stdout: ' + stdout);
	console.log('stderr: ' + stderr);
}

let bluegiga = null;

function getBlueGiga() {
	if (!policy.isBluetoothEnabled(app.getConfig())) {
		console.log('BlueGiga: Bluetooth disabled by config (bluetoothEnabled: false).');
		return null;
	}

	if(null === bluegiga) {
		try {
			bluegiga = require('./bluegiga');
			console.log('BlueGiga module loaded.');
		}
		catch(errblue) {
			console.log('BlueGiga init error: ' + errblue.message);
		}
	}
	
	return bluegiga;
}

this.id = 0;
this.name = 'name';
this.url = '';

this.gpios = [];
this.apps = [];

this.rgbBleState = 0;

this.findGpio = function(gpioid) {
	for(const gp in this.gpios) {
		const gpio = this.gpios[gp];
		if (gpio.id == gpioid)
			return gpio;
	}
	
	return null;
};

this.findGpioFromPin = function(pin) {
	for(const gp in this.gpios) {
		const gpio = this.gpios[gp];
		if (gpio.pin == pin)
			return gpio;
	}
	
	return null;
};

this.removeGpio = function(gpioid) {
	for(let i = this.gpios.length - 1; i >= 0; i--) {
		if(this.gpios[i].id === gpioid) {
			this.gpios[i].release();
			this.gpios.splice(i, 1);
		}
	}
};

this.findAllLeds = function() {
	return this.findAllOfType('led');
};

this.findFirstLed = function() {
	return this.findFirstOfType('led');
};

this.findAllOfType = function(type) {
	const arr = [];
	for(const gp in this.gpios) {
		const gpio = this.gpios[gp];
		if (gpio.getTypeNameLower() == (type || '').toLowerCase())
			arr.push(gpio);
	}
	
	return arr;
};

this.findFirstOfType = function(type) {
	for(const gp in this.gpios) {
		const gpio = this.gpios[gp];
		if (gpio.getTypeNameLower() == (type || '').toLowerCase())
			return gpio;
	}
	
	return null;
};

this.reset = function() {
	// Release hardware lines so a new configuration can claim the same pins.
	for (const gp of this.gpios) {
		try {
			gp.release();
		}
		catch(err) {
			console.log('reset: error releasing GPIO ' + gp.id + ': ' + err.message);
		}
	}
	this.gpios = [];
	this.apps = [];
};

//this.addNewGpio = function(id, name, type, pin, isActiveLow) {
//	var gp = gpio.getNew(id, name, type, pin, isActiveLow);
//	gp.init();
//	
//	this.gpios.push(gp);
//}
this.addNewApp = function(jo) {
	this.apps.push(jo);
	console.log('addNewApp: ' + util.inspect(jo, null, null));

	return jo;
};

this.addNewGpio = function(jo) {
	this.removeGpio(jo.id);
	const gp = gpio.getNew(jo);
	console.log('addNewGpio: ' + util.inspect(gp, null, null));
	gp.init();
		
	this.gpios.push(gp);

	return gp;
};

this.runApp = function(appobj) {
	const fname = 'runApp: ';
	let ret = iot.getBase();

	if (skky.isNullOrUndefined(appobj)) {
		console.log('Could not run application. Invalid object.');
	}
	else {
		switch (appobj.apptype || 0) {
			case constants.APPID_ColorPickerRgb: {
				this.rgbBleState = appobj.state || 0;
				const bg = getBlueGiga();
				if(null === bg)
					ret.addError('Unable to communicate with the m-light using BLE.');
				else
					bg.sendled(appobj.red || 0, appobj.green || 0, appobj.blue || 0);
				break;
			}

			case constants.APPID_Shift8_595:
				ret = this.shift8_595(appobj.sdiid, appobj.rclkid, appobj.srclkid, appobj.val, appobj.byteShiftCount, appobj.ishex || false, appobj.delay || 0);
				console.log('Shift595 ret: ' + util.inspect(ret, null, null));
				if (!ret.allGood()) {
					console.log('shift8_595 errors: ' + util.inspect(ret, null, null));
				}
				break;

			case constants.APPID_LightMeter:
				ret = this.appLightMeter(appobj.gpioid);
				console.log('Light Meter ret: ' + util.inspect(ret, null, null));
				if (!ret.allGood()) {
					console.log('Light Meter errors: ' + util.inspect(ret, null, null));
				}
				break;

			case constants.APPID_SystemCommand: {
				const check = policy.checkSystemCommand(app.getConfig(), appobj.syscmd);
				if (!check.allowed) {
					console.log(fname + check.reason + ' Command: ' + JSON.stringify(appobj.syscmd));
					ret.addError(fname + check.reason);
					break;
				}
				console.log(fname + 'running System Command: ' + JSON.stringify(appobj.syscmd));
				exec(appobj.syscmd, puts);
				break;
			}

			default:
				ret.addError(fname + 'Attempt to run invalid Application with ID: ' + appobj.apptype + '.');
				break;
		}
	}

	return ret;
};

this.getAppStateJson = function(obj) {
	const fname = 'getAppStateJson: ';

	if (skky.isNullOrUndefined(obj))
		return fname + 'empty object passed in.';
	else if (skky.isNullOrUndefined(obj.appid))
		return fname + 'no application id.';
	else if (skky.isNullOrUndefined(obj.apptype))
		return fname + 'no application type.';

	for(const iter in (this.apps || [])) {
		try {
			const gp = this.apps[iter];
			if (obj.appid == gp.appinfo.appid) {
				switch (gp.appinfo.apptype) {
					case constants.APPID_ColorPickerRgb:
						console.log(fname + this.rgbBleState);
						return {
							appid: gp.appinfo.appid,
							apptype: gp.appinfo.apptype,
							state: this.rgbBleState
						};

					case constants.APPID_Thermometer:
						if (skky.hasData(gp.appinfo.fileid)) {
							const temp = readTemp(gp.appinfo.fileid);
							if (temp != -1) {
								return {
									appid: obj.appid,
									apptype: obj.apptype,
									state: temp
								};
							}
							else {
								return 'fileid: ' + gp.appinfo.fileid + ' could not read temperature.';
							}
						}
						else {
							return 'Invalid fileid: ' + skky.nonNull(gp.appinfo.fileid) + '.';
						}
				}
			}
		}
		catch(err) {
			return fname + 'Error adding App status. ' + err.message;
		}
	}

	return 'Could not find app with id ' + obj.appid + ' to retrieve state.';
};

this.getStateJsonFromAll = function() {
	const fname = 'getStateJsonFromAll: ';

	const jos = this.getStateJson(this.gpios);
	
	for(const iter in (this.apps || [])) {
		try {
			const gp = this.apps[iter];

			const jo = {
				appid: gp.appinfo.appid,
				apptype: gp.appinfo.apptype,
			};

			switch (gp.appinfo.apptype) {
				case constants.APPID_ColorPickerRgb:
					//console.log(fname + this.rgbBleState);
					jo.state = this.rgbBleState;
					jos.push(jo);

					break;
				case constants.APPID_Thermometer:
					if (skky.hasData(gp.appinfo.fileid)) {
						const temp = readTemp(gp.appinfo.fileid);
						if (temp != -1) {
							jo.state = temp;
							
							jos.push(jo);
						}
						else {
							console.log('fileid: ' + gp.appinfo.fileid + ' could not read temperature.');
						}
					}
					else {
						console.log('Invalid fileid: ' + skky.nonNull(gp.appinfo.fileid) + '.');
					}

					break;
			}
		}
		catch(err) {
			console.log(fname + 'Error adding App status. ' + err.message);
		}
	}

	return jos;
};

this.getStateJsonFromId = function(gpioid) {
	const fname = 'getStateJsonFromId: ';
	let gp = null;
	let objretarr = [];

	try {
		gp = this.findGpio(gpioid);
		if (null !== gp)
			objretarr = this.getStateJson(gp);
	}
	catch(ex) {
		//console.log('getState error');
		const errret = iot.getWithError(fname + ex.message + '. getState Exception caught on GPIO pin ' + gpioid + '.');
		objretarr.push(errret);
	}

	if (!objretarr.length) {
		objretarr.push(iot.getWithError('No GPIO found for pin ' + gpioid + '.'));
		console.log('No iotret returned.');
	}

	return objretarr;
};

this.getStateJson = function(gpios) {
	const fname = 'getStateJson: ';
	const objretarr = [];

	try {
		if(Object.prototype.toString.call(gpios) === '[object Array]') {
			for (let i = 0, len = gpios.length; i < len; i++) {
				try {
					objretarr.push(gpios[i].getHwStateJson());
				}
				catch(exinner) {
					//console.log('getStateJson error');
					console.error(exinner);
					const errret = iot.getWithError(fname + ' Exception inner: ' + exinner.message);
					objretarr.push(errret);
				}
			}
		}
		else if (null !== gpios) {	// We were just one object.
			objretarr.push(gpios.getHwStateJson());
		}
	}
	catch(ex) {
		console.log(ex);
		const errret = iot.getWithError(fname + ' Exception: ' + ex.message);
		objretarr.push(errret);
	}

	return objretarr;
};

this.sendEvent = function(rsarr) {
	const fname = 'sendEvent: ';
	
	app.sendEventsToServer(rsarr, function(iotmain, jsonret) {
		console.log(fname + 'server returned: ' + util.inspect(jsonret, null, null));
	},
	function(err) {
		console.log(fname + ' Exception: ' + err.message);
	});
};
this.sendEventsForGpios = function(gpios) {
	//var states = (this.getStateJson(gpios) || []);
	//var ret = [];
	//
	//for(var i = 0; i < states.length; ++i) {
	//	ret.push(iot.getWithObject(states[i]));
	//}
	//
	//this.sendEvent(ret);
	this.sendEvent(this.getStateJson(gpios) || []);
};
/*
0000000;      // space
   8'h 30 : abcdefg  =  7'b 0111111;      // 0   
   8'h 31 : abcdefg  =  7'b 0000110;      // 1   
   8'h 32 : abcdefg  =  7'b 1011011;      // 2   
   8'h 33 : abcdefg  =  7'b 1001111;      // 3   
   8'h 34 : abcdefg  =  7'b 1100110;      // 4   
   8'h 35 : abcdefg  =  7'b 1101101;      // 5   
   8'h 36 : abcdefg  =  7'b 1111101;      // 6   
   8'h 37 : abcdefg  =  7'b 0000111;      // 7   
   8'h 38 : abcdefg  =  7'b 1111111;      // 8   
   8'h 39 : abcdefg  =  7'b 1101111;      // 9   
   8'h 41 : abcdefg  =  7'b 1110111;      // A   
   8'h 42 : abcdefg  =  7'b 1111111;      // B   
   8'h 43 : abcdefg  =  7'b 0111001;      // C   
   8'h 44 : abcdefg  =  7'b 0111111;      // D   
   8'h 45 : abcdefg  =  7'b 1111001;      // E   
   8'h 46 : abcdefg  =  7'b 1110001;      // F   
   8'h 47 : abcdefg  =  7'b 0111101;      // G   
   8'h 48 : abcdefg  =  7'b 1110110;      // H   
   8'h 49 : abcdefg  =  7'b 0000110;      // I   
   8'h 4A : abcdefg  =  7'b 0011110;      // J   
   8'h 4B : abcdefg  =  7'b 1110101;      // K   
   8'h 4C : abcdefg  =  7'b 0111000;      // L   
   8'h 4D : abcdefg  =  7'b 0110111;      // M   
   8'h 4E : abcdefg  =  7'b 0110100;      // N   
   8'h 4F : abcdefg  =  7'b 0111111;      // O   
   8'h 50 : abcdefg  =  7'b 1110011;      // P     
   8'h 51 : abcdefg  =  7'b 1100111;      // Q     
   8'h 52 : abcdefg  =  7'b 1110111;      // R     
   8'h 53 : abcdefg  =  7'b 1101101;      // S     
   8'h 54 : abcdefg  =  7'b 0000111;      // T     
   8'h 55 : abcdefg  =  7'b 0111110;      // U     
   8'h 56 : abcdefg  =  7'b 1100010;      // V     
   8'h 57 : abcdefg  =  7'b 1111110;      // W     
   8'h 58 : abcdefg  =  7'b 1110110;      // X     
   8'h 59 : abcdefg  =  7'b 1101110;      // Y     
   8'h 5A : abcdefg  =  7'b 1011011;      // Z     
   8'h 61 : abcdefg  =  7'b 1011111;      // a   
   8'h 62 : abcdefg  =  7'b 1111100;      // b   
   8'h 63 : abcdefg  =  7'b 1011000;      // c   
   8'h 64 : abcdefg  =  7'b 1011110;      // d   
   8'h 65 : abcdefg  =  7'b 1111011;      // e   
   8'h 66 : abcdefg  =  7'b 1110001;      // f   
   8'h 67 : abcdefg  =  7'b 1101111;      // g   
   8'h 68 : abcdefg  =  7'b 1110100;      // h   
   8'h 69 : abcdefg  =  7'b 0000100;      // i   
   8'h 6A : abcdefg  =  7'b 0011110;      // j   
   8'h 6B : abcdefg  =  7'b 1111010;      // k   
   8'h 6C : abcdefg  =  7'b 0110000;      // l   
   8'h 6D : abcdefg  =  7'b 0110111;      // m   
   8'h 6E : abcdefg  =  7'b 1010100;      // n   
   8'h 6F : abcdefg  =  7'b 1011100;      // o   
   8'h 70 : abcdefg  =  7'b 1110011;      // p     
   8'h 71 : abcdefg  =  7'b 1100111;      // q     
   8'h 72 : abcdefg  =  7'b 1010000;      // r     
   8'h 73 : abcdefg  =  7'b 1101101;      // s     
   8'h 74 : abcdefg  =  7'b 1111000;      // t     
   8'h 75 : abcdefg  =  7'b 0011100;      // u     
   8'h 76 : abcdefg  =  7'b 1100010;      // v     
   8'h 77 : abcdefg  =  7'b 1111110;      // w     
   8'h 78 : abcdefg  =  7'b 1110110;      // x     
   8'h 79 : abcdefg  =  7'b 1101110;      // y     
   8'h 7A : abcdefg  =  7'b 1011011;      // z     
   default  abcdefg  =  7'b 1000000;      // -
   endcase
endfunction
 */
this.shift8_595 = function(sdi, rclk, srclk, str, byteShiftCount, ishex, delay) {
	const ret = iot.getBase();
	let s = '';
	if (!skky.hasData(str)) {
		ret.addError('No data.');
		return ret;
	}
	
	ishex = (ishex || false);
	if ((delay || 0) < 1)
		delay = 500000;
	else
		delay *= 1000;	// Convert from milliseconds to microseconds.
	console.log('Running Shift8_595 app with ' + str + ', ishex: ' + ishex + ', delay: ' + delay + ' milliseconds on SDI: ' + sdi + ', RCLK: ' + rclk + ', SRCLK: ' + srclk + ', byteShiftCount: ' + byteShiftCount + '.');

	const gsdi = this.findGpio(sdi);
	if (skky.isNullOrUndefined(gsdi)) {
		ret.addError('SDI is invalid.');
		return ret;
	}
	const grclk = this.findGpio(rclk);
	if (skky.isNullOrUndefined(grclk)) {
		ret.addError('RCLK is invalid.');
		return ret;
	}
	const gsrclk = this.findGpio(srclk);
	if (skky.isNullOrUndefined(gsrclk)) {
		ret.addError('SRCLK is invalid.');
		return ret;
	}
	
	byteShiftCount = (byteShiftCount || 1);
	
	const len = str.length;
	let i = 0, j = 0;
	//var s = '';
	let ch = [];
	ch.push(0); ch.push(0); ch.push(0); ch.push(0);
	this.shift8_595raw(gsdi, grclk, gsrclk, ch);
	// Hex is in two-byte increments.
	if (ishex) {
		for(i = 0; i < len; i += (2 * byteShiftCount)) {
			ch = [];
			
			for(j = 0; (j < (byteShiftCount * 2)) && (i + j < len); j += 2) {
				s = str.substring(i + j, i + j + 2);
				console.log(parseInt(s, 16));
				ch.push(parseInt(s, 16));
			}

			if (i > 0)
				skky.usleep(delay);

			while (ch.length < byteShiftCount) {
				ch.push(0);
			}
			s = this.shift8_595raw(gsdi, grclk, gsrclk, ch);
			if (skky.hasData(s))
				ret.addError(s);
		}
	}
	else {
		for(i = 0; i < len; i += byteShiftCount) {
			if (byteShiftCount == 1) {
				s = this.shift8_595raw(gsdi, grclk, gsrclk, str.substring(i, i + 1));
				if (skky.hasData(s))
					ret.addError(s);
			}
			else {
				ch = [];
				for(j = 0; (j < byteShiftCount) && (i + j < len); ++j) {
					ch.push(str.substring(i + j, i + j + 1));
				}

				if (i > 0)
					skky.usleep(delay);
						
				while (ch.length < byteShiftCount) {
					ch.push(0);
				}
				s = this.shift8_595raw(gsdi, grclk, gsrclk, ch);
				if (skky.hasData(s))
					ret.addError(s);
			}
		}
	}
	
	return ret;
};
this.shift8_595raw = function(gsdi, grclk, gsrclk, ch) {
	if (skky.isNullOrUndefined(ch)) {
		return 'shift8_595raw: received NaN. Not writing. No action taken.';
	}
	else if (null === gsdi || null === grclk || null === gsrclk) {
		return 'shift8_595raw: No GPIO.';
	}
	console.log('shift8_595raw: writing value of ' + ch + '.');

	const mask = [1, 2, 4, 8, 0x10, 0x20, 0x40, 0x80];
//	const mask = [0x80, 0x40, 0x20, 0x10, 8, 4, 2, 1];
	let ctr = 0;
	while(true) {
		const c = skky.getObject(ch, ctr);
		if (null === c)
			break;
console.log('writing: ' + c);
		for(let i = 0; i < 8; ++i) {
			const bit = c & mask[i];
	console.log('bit: ' + bit);
			gsdi.setHwState(bit ? 1 : 0);
			gsrclk.on();
			skky.usleep(2);
			gsrclk.off();
		}
		
		++ctr;
	}

	grclk.on();
	skky.usleep(1);
	grclk.off();
	
	gsdi.setHwState(0);
	return null;
};

this.appLightMeter = function(gpioid) {
	const ret = iot.getBase();

	const ggpio = this.findGpio(gpioid);
	if (skky.isNullOrUndefined(ggpio)) {
		ret.addError('Light Meter GPIO pin is invalid.');
		return ret;
	}
	
	let measurement = 0;
	ggpio.setAsOutput();
	ggpio.turnOff();
	skky.usleep(1000000);
	ggpio.setAsInput();
	const dstart = new Date();
	while (1) {
		const read = ggpio.readRaw();
		if (read > 0 || (Date.now() - dstart) >= 600) {
			break;
		}
		
		++measurement;
	}
	//console.log('measurement: ' + measurement);
	ret.code = measurement;	
	return ret;
};

function readTemp(fileid) {
	//var fname = 'readTemp: ';

	const buffer = fs.readFileSync('/sys/bus/w1/devices/' + fileid + '/w1_slave');
	if (skky.hasData(buffer)) {
		// Example w1_slave file
		//6f 01 4b 46 7f ff 0c 10 ee : crc=ee YES
		//6f 01 4b 46 7f ff 0c 10 ee t=22937

		// Read data from file (using fast node ASCII encoding).
		const data = buffer.toString('ascii').split(" "); // Split by space
		if (skky.hasData(data, 1)) {
			// Extract temperature from string and divide by 1000 to give celsius
			return parseFloat(data[data.length-1].split("=")[1]);
			// temp /= 1000.0;
		}
	}

	return -1;
}
