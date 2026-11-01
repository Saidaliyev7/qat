react                  replaced by            qat
react-dom              replaced by            qat (render)
react-router-dom       replaced by            @qat/router
@tanstack/react-query  replaced by            @qat/load
zustand                replaced by            @qat/store
styled-components      replaced by            <style> in .qx (class and style:--var bindings)
react-hook-form        replaced by            @qat/form
react-helmet-async     replaced by            @qat/head
@mui/material          keep via bridge-react  React components: mount them in a bridge-react island (its own React copy)
recharts               keep via bridge-react  React components: mount them in a bridge-react island (its own React copy)
clsx                   replaced by            class:name={…} bindings (or keep: it works as is)
date-fns               works as is            framework-independent
zod                    works as is            framework-independent
next                   no equivalent          a React framework (routing, SSR, server components): the app moves, not the package
@vitejs/plugin-react   replaced by            nothing (qat compiles JSX)
vite                   replaced by            qat dev / qat compress
typescript             works as is            framework-independent
