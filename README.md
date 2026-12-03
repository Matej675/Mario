# Tilt Rally

**Play:** https://matej675.github.io/Mario/ (open it on the tablet, then scan the QR code with your phone)

A racing game that runs on a tablet (or any big screen) and uses your **phone as the steering wheel**.
Hold the phone sideways and tilt it like a wheel to steer. Hold the right thumb on GAS and the left thumb on BRAKE.

- `index.html`: the game. Open it on the tablet.
- `controller.html`: the steering wheel. Open it on the phone by scanning the QR code the tablet shows.

The two devices talk directly to each other over WebRTC ([PeerJS](https://peerjs.com)).
The free public PeerJS service is used only to introduce them, so you don't need your own server.
Everything is plain static files with no build step.

## Putting it online (GitHub Pages)

Phones only allow tilt sensors on **https** pages, so the files must be hosted. GitHub Pages is free:

1. On a free GitHub plan, Pages only works for **public** repositories.
   In the repo, go to **Settings → General → Danger Zone → Change visibility** and make it public.
2. Go to **Settings → Pages**. Under *Build and deployment*, choose **Deploy from a branch**.
   Pick the branch with these files and the `/ (root)` folder, then **Save**.
3. After a minute the game is live at `https://matej675.github.io/Mario/`.

## Playing

1. Open the game link on the tablet. Tap **Full screen** if you like.
2. On the phone, scan the QR code with the camera, or open `…/controller.html` and type the 4-letter code.
3. Tap **Connect**. On iPhone, allow *Motion & Orientation* access when asked.
4. Turn the phone sideways and press **GAS** to start. Three laps against seven cars.

Phone buttons:

- **Recenter**: makes the way you're holding the phone right now count as "straight".
- **Steering**: switches between gentle, normal and sharp.
- **Auto-gas**: the car accelerates on its own (good for kids). Brake still works.
- **Use touch**: steer by dragging across the wheel instead of tilting.

No phone? Choose **Play with touch on this tablet**, or use the arrow keys on a computer.

Both devices on the same Wi-Fi is the most reliable setup. Phone vibration works on Android, but iPhones don't allow it from web pages.

## Testing with your own pairing server

Add `?peer=host:port` to the tablet URL to use your own [PeerJS server](https://github.com/peers/peerjs-server)
instead of the public one. The QR code passes the setting on to the phone.
