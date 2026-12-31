"""Make the home banner optional, independently of the video theme."""
from pathlib import Path


def apply(html):
    def patch(old, new):
        nonlocal html
        if html.count(old) != 1:
            raise ValueError(('home', html.count(old), old[:90]))
        html = html.replace(old, new)

    # Keep the actual skyline behind the sign, including the foreground wires.
    start = html.index(' // Rooftop arcade sign')
    end = html.index(' for(let i=0;i<3;i++)line(252,91', start)
    html = html[:start] + html[end:]

    patch('</head>', '<style>\n' + Path(__file__).with_suffix('.css').read_text() + '\n</style></head>')
    patch(' art ||=panorama();\n', '')
    patch('<section class="hero"><div class="hero-copy">',
          '<section class="hero home-plain"><label class="home-toggle"><input type="checkbox" autocomplete="off" data-home-art>Show art</label><div class="hero-copy">')
    patch(" root.querySelector('.hero').style.backgroundImage='url('+art+')'", """ const hero=root.querySelector('.hero'),toggle=hero.querySelector('[data-home-art]');
 const key='studio.v9.home.art';
 function paintHome(){
   const on=StudioPrefs.getItem(key)==='1';
   toggle.checked=on;
   hero.classList.toggle('home-plain',!on);
   hero.style.backgroundImage=on?'url('+(art ||= panorama())+')':'';
 }
 toggle.onchange=()=>{
   StudioPrefs.setItem(key,toggle.checked?'1':'0');
   paintHome();
 };
 paintHome();
 // The shared settings can arrive after initial paint, even in an empty library.
 window.addEventListener('studio-preferences-loaded',paintHome);
 cleanup=()=>window.removeEventListener('studio-preferences-loaded',paintHome);""")
    return html
