#! /bin/sh
# start.sh: used by the SysV init script (gero-init-pi). systemd runs node directly.

if [ -z "$NODE_PATH" ]; then
	export NODE_PATH=/usr/lib/nodejs:/usr/lib/node_modules:/usr/share/javascript
	echo "NODE_PATH updated to ${NODE_PATH}"
else
	echo "NODE_PATH is ${NODE_PATH}"
fi

delayScript()
{
	# Give the network and Bluetooth stacks time to come up.
	sleep 30

	cd /opt/geroix/gero || exit 1
	node index.js
}

delayScript &
