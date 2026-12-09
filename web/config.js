// Site-wide dialpad settings. Everything is optional; defaults work for the standard deployment.
window.CENTERNEX_DIALPAD_CONFIG = {
  // If set, numbers typed/clicked without "+" and with exactly 10 digits get "+<code>" in front
  // (e.g. '1' turns "(404) 555-1234" into "+14045551234"). Leave '' to dial numbers as given.
  defaultCountryCode: '',

  // WebRTC ICE servers for agents behind strict networks. Empty works for most offices because the
  // server advertises its public IP. Add a TURN server here if some agents get no audio.
  iceServers: [],

  // Defaults derived from the page address; override only for unusual setups.
  // wsUrl: 'wss://dialpad.example.com/ws',
  // sipDomain: 'dialpad.example.com',
};
